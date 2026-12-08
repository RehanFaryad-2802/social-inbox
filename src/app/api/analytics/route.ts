import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { readCachedItems, writeCachedItems } from "@/lib/server-cache";
import { getAccounts } from "@/lib/platforms/accounts";
import { platforms } from "@/lib/platforms";
import {
  fetchFacebookAccountAnalytics,
} from "@/lib/platforms/facebook";
import {
  fetchInstagramAccountAnalytics,
} from "@/lib/platforms/instagram";
import { fetchTikTokAccountAnalytics } from "@/lib/platforms/tiktok";
import { fetchYoutubeAccountAnalytics } from "@/lib/platforms/youtube";
import type { SocialPost } from "@/lib/platforms/types";

const jobs = [
  {
    platform: "youtube",
    accountPlatform: "google",
    audienceLabel: "Subscribers",
    fetchAccountAnalytics: fetchYoutubeAccountAnalytics,
  },
  {
    platform: "facebook",
    accountPlatform: "facebook",
    audienceLabel: "Followers",
    fetchAccountAnalytics: fetchFacebookAccountAnalytics,
  },
  {
    platform: "instagram",
    accountPlatform: "facebook",
    audienceLabel: "Followers",
    fetchAccountAnalytics: fetchInstagramAccountAnalytics,
  },
  {
    platform: "tiktok",
    accountPlatform: "tiktok",
    audienceLabel: "Followers",
    fetchAccountAnalytics: fetchTikTokAccountAnalytics,
  },
] as const;

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  const userId = session.user.id;
  const forceRefresh = new URL(request.url).searchParams.get("refresh") === "1";
  const results = await Promise.all(jobs.map(async (job) => {
    let accounts;
    try {
      accounts = await getAccounts(userId, job.accountPlatform);
    } catch (error) {
      return {
        platform: job.platform,
        connected: false,
        accountName: "",
        audienceLabel: job.audienceLabel,
        audienceCount: null,
        lifetimeViews: null,
        lifetimeLikes: null,
        publishedContentCount: null,
        posts: [],
        accountError: errorMessage(error, "Could not load this connection."),
      };
    }

    if (accounts.length === 0) {
      return {
        platform: job.platform,
        connected: false,
        accountName: "",
        audienceLabel: job.audienceLabel,
        audienceCount: null,
        lifetimeViews: null,
        lifetimeLikes: null,
        publishedContentCount: null,
        posts: [],
      };
    }

    const accountResults = await Promise.all(accounts.map(async (account) => {
      try {
        const data = await job.fetchAccountAnalytics(account);
        return {
          data: {
            accountName: data.accountName,
            audienceCount: data.audienceCount,
            lifetimeViews: "lifetimeViews" in data ? data.lifetimeViews : null,
            lifetimeLikes: "lifetimeLikes" in data ? data.lifetimeLikes : null,
            publishedContentCount:
              "publishedContentCount" in data ? data.publishedContentCount : null,
          },
        };
      } catch (error) {
        return { error: errorMessage(error, "Could not load account statistics.") };
      }
    }));
    const accountData = accountResults.flatMap((result) => result.data ? [result.data] : []);
    const accountErrors = accountResults.flatMap((result) => result.error ? [result.error] : []);

    let posts: SocialPost[] = [];
    let postsError: string | undefined;
    try {
      const cachedRows = await readCachedItems<SocialPost>(userId, "posts", {
        platform: job.platform,
        limit: 100,
      });
      posts = cachedRows.map((row) => row.item.data);
      const lastCachedAt = Math.max(
        0,
        ...cachedRows.map((row) => Date.parse(row.lastSyncedAt) || 0),
      );
      const cacheIsStale =
        forceRefresh || posts.length === 0 || Date.now() - lastCachedAt > 5 * 60 * 1000;

      if (cacheIsStale) {
        try {
          const adapter = platforms[job.platform];
          const fetchPosts = adapter.fetchPosts;
          if (!fetchPosts) {
            throw new Error(`Loading ${job.platform} posts is not supported.`);
          }
          const pages = await Promise.all(
            accounts.map((account) => fetchPosts(account)),
          );
          const fetchedPosts = pages.flatMap((page) => page.posts);
          posts = fetchedPosts;
          await writeCachedItems(
            userId,
            job.platform,
            "posts",
            fetchedPosts.map((post) => ({
              id: post.id,
              sortTime: post.publishedAt,
              data: post,
            })),
          );
        } catch (error) {
          postsError = errorMessage(error, `Could not load ${job.platform} posts.`);
        }
      }
    } catch (error) {
      postsError = errorMessage(error, `Could not load cached ${job.platform} posts.`);
    }

    const sumMetric = (key: "audienceCount" | "lifetimeViews" | "lifetimeLikes" | "publishedContentCount") => {
      const values = accountData
        .map((data) => data[key])
        .filter((value): value is number => typeof value === "number");
      return values.length ? values.reduce((total, value) => total + value, 0) : null;
    };

    return {
      platform: job.platform,
      connected: true,
      accountName: accountData.map((data) => data.accountName).filter(Boolean).join(", ") ||
        `${job.platform[0].toUpperCase()}${job.platform.slice(1)}`,
      audienceLabel: job.audienceLabel,
      audienceCount: sumMetric("audienceCount"),
      lifetimeViews: sumMetric("lifetimeViews"),
      lifetimeLikes: sumMetric("lifetimeLikes"),
      publishedContentCount: sumMetric("publishedContentCount"),
      posts,
      ...(accountErrors.length ? { accountError: accountErrors.join(" ") } : {}),
      ...(postsError ? { postsError } : {}),
    };
  }));

  return NextResponse.json(
    { platforms: results, updatedAt: new Date().toISOString() },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
