import { after } from "next/server";
import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { GoogleReconnectRequiredError } from "@/lib/google-token";
import { TikTokReconnectRequiredError } from "@/lib/tiktok-token";
import { getAccounts } from "@/lib/platforms/accounts";
import { platforms } from "@/lib/platforms";
import {
  readCacheSync,
  readCachedItems,
  writeCachedItems,
  writeCacheSync,
} from "@/lib/server-cache";
import type { PlatformName, SocialPost } from "@/lib/platforms/types";

type PostsResponse = {
  posts: SocialPost[];
  connected: PlatformName[];
  errors: Array<{ platform: PlatformName; message: string; reconnect?: boolean }>;
  nextCursor: string | null;
  lastUpdated: string;
  cacheError?: string;
};

const jobs: Array<{
  platform: PlatformName;
  accountPlatform: "google" | "facebook" | "instagram" | "tiktok";
}> = [
  { platform: "youtube", accountPlatform: "google" },
  { platform: "facebook", accountPlatform: "facebook" },
  { platform: "instagram", accountPlatform: "instagram" },
  { platform: "tiktok", accountPlatform: "tiktok" },
];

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

async function refreshFirstPostPage(userId: string) {
  await Promise.all(jobs.map(async ({ platform, accountPlatform }) => {
    try {
      const accounts = await getAccounts(userId, accountPlatform);
      const posts: SocialPost[] = [];
      const cursors: Record<string, string> = {};
      for (const account of accounts) {
        const adapter = platforms[platform];
        if (!adapter.fetchPosts) continue;
        const result = await adapter.fetchPosts(account);
        posts.push(...result.posts);
        if (result.nextCursor) {
          cursors[`${platform}:${account.providerAccountId}`] = result.nextCursor;
        }
      }
      await writeCachedItems(
        userId,
        platform,
        "posts",
        posts.map((post) => ({ id: post.id, sortTime: post.publishedAt, data: post })),
      );
      await writeCacheSync(
        userId,
        platform,
        "posts",
        Object.keys(cursors).length ? JSON.stringify(cursors) : null,
      );
    } catch (error) {
      console.error(`Background ${platform} post refresh failed:`, error);
    }
  }));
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
    return NextResponse.json({ error: getErrorMessage(error) }, { status: 400 });
  }
  const refresh = new URL(request.url).searchParams.get("refresh") === "1";
  let cacheError: string | undefined;

  if (!refresh && Object.keys(cursor).length === 0) {
    try {
      const cachedRows = await readCachedItems<SocialPost>(userId, "posts", { limit: 1_000 });
      if (cachedRows.length > 0) {
        const byPlatform = new Map<PlatformName, SocialPost[]>();
        for (const row of cachedRows) {
          const platformPosts = byPlatform.get(row.platform) ?? [];
          if (platformPosts.length < 25) platformPosts.push(row.item.data);
          byPlatform.set(row.platform, platformPosts);
        }
        const cachedPosts = [...byPlatform.values()].flat()
          .sort((a, b) => (Date.parse(b.publishedAt) || 0) - (Date.parse(a.publishedAt) || 0));
        const cachedSync = await readCacheSync(userId, "posts");
        const nextCursor: Record<string, string> = {};
        for (const sync of cachedSync) {
          if (sync.cursor) Object.assign(nextCursor, readCursor(sync.cursor));
        }
        const syncTimes = cachedSync.map((row) => Date.parse(row.lastSyncedAt) || 0);
        const oldestSync = Math.min(
          ...(syncTimes.length
            ? syncTimes
            : cachedRows.map((row) => Date.parse(row.lastSyncedAt) || 0)),
        );
        if (Date.now() - oldestSync > 60_000 || !cachedSync.length) {
          after(() => refreshFirstPostPage(userId));
        }
        const response: PostsResponse = {
          posts: cachedPosts,
          connected: [...byPlatform.keys()],
          errors: [],
          nextCursor: Object.keys(nextCursor).length ? JSON.stringify(nextCursor) : null,
          lastUpdated: new Date(oldestSync).toISOString(),
        };
        return NextResponse.json(response, {
          headers: { "Cache-Control": "private, no-store" },
        });
      }
    } catch (error) {
      cacheError = getErrorMessage(error);
    }
  }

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
            reconnect:
              (platform === "youtube" && error instanceof GoogleReconnectRequiredError) ||
              (platform === "tiktok" && error instanceof TikTokReconnectRequiredError),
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
    lastUpdated: new Date().toISOString(),
  };
  if (cacheError) response.cacheError = `Server cache could not be read: ${cacheError}`;

  try {
    await Promise.all(jobs.map(async ({ platform }) => {
      const platformPosts = uniquePosts.filter((post) => post.platform === platform);
      await writeCachedItems(
        userId,
        platform,
        "posts",
        platformPosts.map((post) => ({ id: post.id, sortTime: post.publishedAt, data: post })),
      );
      if (Object.keys(cursor).length === 0) {
        const platformCursors = Object.fromEntries(
          Object.entries(nextCursor).filter(([key]) => key.startsWith(`${platform}:`)),
        );
        await writeCacheSync(
          userId,
          platform,
          "posts",
          Object.keys(platformCursors).length ? JSON.stringify(platformCursors) : null,
        );
      }
    }));
  } catch (error) {
    response.cacheError = `Posts loaded, but the server cache could not be updated: ${getErrorMessage(error)}`;
  }

  return NextResponse.json(response, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
