import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { GoogleReconnectRequiredError } from "@/lib/google-token";
import { getAccounts } from "@/lib/platforms/accounts";
import { platforms } from "@/lib/platforms";
import type { PlatformName, SocialPost } from "@/lib/platforms/types";

type PostsResponse = {
  posts: SocialPost[];
  connected: PlatformName[];
  errors: Array<{ platform: PlatformName; message: string; reconnect?: boolean }>;
  nextCursor: string | null;
};

const responseCache = new Map<string, { expiresAt: number; response: PostsResponse }>();

function readCursor(value: string | null) {
  if (!value) return {};
  if (value.length > 10_000) throw new Error("The posts page cursor is too large.");
  const parsed: unknown = JSON.parse(value);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("The posts page cursor is invalid.");
  }
  const cursor: Record<string, string> = {};
  for (const [key, token] of Object.entries(parsed)) {
    if (typeof token !== "string" || key.length > 600 || token.length > 4_000) {
      throw new Error("The posts page cursor is invalid.");
    }
    cursor[key] = token;
  }
  return cursor;
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "This account's posts could not be loaded.";
}

export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }
  const userId = session.user.id;

  let cursor: Record<string, string>;
  try {
    cursor = readCursor(new URL(request.url).searchParams.get("cursor"));
  } catch (error) {
    return NextResponse.json(
      { error: getErrorMessage(error) },
      { status: 400 },
    );
  }

  const cacheKey = `${userId}:${JSON.stringify(cursor)}`;
  const refresh = new URL(request.url).searchParams.get("refresh") === "1";
  const cached = responseCache.get(cacheKey);
  if (!refresh && cached && cached.expiresAt > Date.now()) {
    return NextResponse.json(cached.response, {
      headers: { "Cache-Control": "private, max-age=60" },
    });
  }
  if (cached && cached.expiresAt <= Date.now()) responseCache.delete(cacheKey);

  const jobs: Array<{
    platform: PlatformName;
    accountPlatform: "google" | "facebook" | "instagram";
  }> = [
    { platform: "youtube", accountPlatform: "google" },
    { platform: "facebook", accountPlatform: "facebook" },
    { platform: "instagram", accountPlatform: "instagram" },
  ];
  const posts: SocialPost[] = [];
  const connected: PlatformName[] = [];
  const errors: PostsResponse["errors"] = [];
  const nextCursor: Record<string, string> = {};

  await Promise.all(
    jobs.map(async ({ platform, accountPlatform }) => {
      let accounts: Awaited<ReturnType<typeof getAccounts>>;
      try {
        accounts = await getAccounts(userId, accountPlatform);
      } catch (error) {
        errors.push({ platform, message: getErrorMessage(error) });
        return;
      }
      if (accounts.length === 0) return;
      connected.push(platform);

      const adapter = platforms[platform];
      for (const account of accounts) {
        const accountKey = `${platform}:${account.providerAccountId}`;
        try {
          if (!adapter.fetchPosts) {
            throw new Error(`Loading ${platform} posts is not supported.`);
          }
          const result = await adapter.fetchPosts(account, cursor[accountKey]);
          posts.push(...result.posts);
          if (result.nextCursor) nextCursor[accountKey] = result.nextCursor;
        } catch (error) {
          errors.push({
            platform,
            message: getErrorMessage(error),
            reconnect: platform === "youtube" && error instanceof GoogleReconnectRequiredError,
          });
        }
      }
    }),
  );

  const uniquePosts = [
    ...new Map(posts.map((post) => [`${post.platform}:${post.id}`, post])).values(),
  ].sort((a, b) => (Date.parse(b.publishedAt) || 0) - (Date.parse(a.publishedAt) || 0));
  const response: PostsResponse = {
    posts: uniquePosts,
    connected: [...new Set(connected)],
    errors,
    nextCursor: Object.keys(nextCursor).length ? JSON.stringify(nextCursor) : null,
  };
  responseCache.set(cacheKey, { expiresAt: Date.now() + 60_000, response });
  if (responseCache.size > 100) {
    for (const [key, item] of responseCache) {
      if (item.expiresAt <= Date.now()) responseCache.delete(key);
    }
    while (responseCache.size > 100) {
      const oldestKey = responseCache.keys().next().value;
      if (!oldestKey) break;
      responseCache.delete(oldestKey);
    }
  }

  return NextResponse.json(response, {
    headers: { "Cache-Control": "private, max-age=60" },
  });
}
