"use client";

import Link from "next/link";
import { useSession } from "next-auth/react";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  Eye,
  Heart,
  RefreshCw,
  UsersRound,
} from "lucide-react";
import AuthButtons from "@/components/auth-buttons";
import PlatformIcon from "@/components/platform-icon";
import SectionPageHeader from "@/components/section-page-header";
import type { PlatformName, SocialPost } from "@/lib/platforms/types";

type AnalyticsPlatform = {
  platform: Exclude<PlatformName, "gmail">;
  connected: boolean;
  accountName: string;
  audienceLabel: "Followers" | "Subscribers";
  audienceCount: number | null;
  lifetimeViews: number | null;
  lifetimeLikes: number | null;
  publishedContentCount: number | null;
  posts: SocialPost[];
  accountError?: string;
  postsError?: string;
};

type AnalyticsResponse = {
  platforms: AnalyticsPlatform[];
  updatedAt: string;
  error?: string;
};

type Range = "7" | "30" | "90" | "all";

let analyticsRequest: Promise<AnalyticsResponse> | null = null;

function requestAnalytics(refresh: boolean) {
  if (analyticsRequest) return analyticsRequest;
  const query = refresh ? "?refresh=1" : "";
  const request = fetch(`/api/analytics${query}`, { cache: "no-store" }).then(
    async (response) => {
      const result = await response.json() as AnalyticsResponse;
      if (!response.ok) throw new Error(result.error || "Could not load analytics.");
      return result;
    },
  );
  analyticsRequest = request;
  void request.then(
    () => {
      if (analyticsRequest === request) analyticsRequest = null;
    },
    () => {
      if (analyticsRequest === request) analyticsRequest = null;
    },
  );
  return request;
}

function formatNumber(value: number | null | undefined) {
  return typeof value === "number" ? value.toLocaleString() : "—";
}

function rangeStart(range: Range) {
  if (range === "all") return 0;
  return Date.now() - Number(range) * 24 * 60 * 60 * 1000;
}

function filterPosts(posts: SocialPost[], range: Range) {
  const start = rangeStart(range);
  return posts.filter((post) => {
    const published = Date.parse(post.publishedAt);
    return Number.isFinite(published) && published >= start;
  });
}

function postViews(posts: SocialPost[]) {
  const values = posts.flatMap((post) =>
    typeof post.viewCount === "number" && Number.isFinite(post.viewCount)
      ? [post.viewCount]
      : [],
  );
  return values.length ? values.reduce((total, value) => total + value, 0) : null;
}

function postInteractions(posts: SocialPost[]) {
  let total = 0;
  let known = false;
  for (const post of posts) {
    if (typeof post.likeCount === "number" && Number.isFinite(post.likeCount)) {
      total += post.likeCount;
      known = true;
    }
    if (typeof post.commentCount === "number" && Number.isFinite(post.commentCount)) {
      total += post.commentCount;
      known = true;
    }
  }
  return known ? total : null;
}

function displayPlatform(platform: string) {
  return platform.charAt(0).toUpperCase() + platform.slice(1);
}

export default function AnalyticsPage() {
  const { data: session, status } = useSession();
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [range, setRange] = useState<Range>("30");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      setData(await requestAnalytics(refresh));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load analytics.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (status !== "authenticated") return;
    let active = true;
    void requestAnalytics(false)
      .then((result) => {
        if (active) setData(result);
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(cause instanceof Error ? cause.message : "Could not load analytics.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [status]);

  const platformRows = useMemo(() => (data?.platforms ?? []).map((platform) => ({
    ...platform,
    filteredPosts: filterPosts(platform.posts, range),
  })), [data, range]);

  const summary = useMemo(() => {
    const connected = platformRows.filter((platform) => platform.connected);
    const audience = connected.flatMap((platform) =>
      typeof platform.audienceCount === "number" ? [platform.audienceCount] : [],
    );
    const views = connected.flatMap((platform) => {
      const total = postViews(platform.filteredPosts);
      return total === null ? [] : [total];
    });
    const interactions = connected.flatMap((platform) => {
      const total = postInteractions(platform.filteredPosts);
      return total === null ? [] : [total];
    });
    return {
      audience: audience.length ? audience.reduce((sum, value) => sum + value, 0) : null,
      views: views.length ? views.reduce((sum, value) => sum + value, 0) : null,
      interactions: interactions.length
        ? interactions.reduce((sum, value) => sum + value, 0)
        : null,
      posts: connected.reduce((sum, platform) => sum + platform.filteredPosts.length, 0),
    };
  }, [platformRows]);

  const maxPlatformViews = Math.max(
    1,
    ...platformRows.map((platform) => postViews(platform.filteredPosts) ?? 0),
  );
  const topPosts = platformRows
    .flatMap((platform) => platform.filteredPosts)
    .sort((a, b) => (b.viewCount ?? -1) - (a.viewCount ?? -1))
    .slice(0, 8);

  if (status === "loading") {
    return (
      <main className="app-page-content min-h-screen bg-[var(--background)] text-[var(--foreground)]">
        <SectionPageHeader title="Analytics" />
        <p className="mx-auto max-w-5xl px-4 py-8 text-sm text-[var(--muted)]">Loading account...</p>
      </main>
    );
  }

  if (!session) {
    return (
      <main className="app-page-content min-h-screen bg-[var(--background)] text-[var(--foreground)]">
        <SectionPageHeader title="Analytics" />
        <section className="app-card mx-auto mt-8 w-[calc(100%-2rem)] max-w-md p-6">
          <h2 className="text-xl font-bold">Sign in to view analytics</h2>
          <p className="mt-2 text-sm text-[var(--muted)]">Connect a social account to see audience and post performance.</p>
          <div className="mt-5"><AuthButtons /></div>
        </section>
      </main>
    );
  }

  return (
    <main className="app-page-content min-h-screen bg-[var(--background)] pb-20 text-[var(--foreground)]">
      <SectionPageHeader
        title="Analytics"
        lastUpdated={data?.updatedAt ? Date.parse(data.updatedAt) : null}
        onRefresh={() => void load(true)}
        refreshing={refreshing}
      />
      <div className="mx-auto max-w-6xl space-y-5 px-4 py-4 sm:px-6">
        <section className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-xl font-bold">Performance overview</h2>
            <p className="mt-1 text-sm text-[var(--muted)]">
              Compare the connected accounts and their recent content.
            </p>
          </div>
          <label className="flex items-center gap-2 text-sm font-medium">
            <span className="text-[var(--muted)]">Period</span>
            <select
              value={range}
              onChange={(event) => setRange(event.target.value as Range)}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[var(--foreground)]"
            >
              <option value="7">Last 7 days</option>
              <option value="30">Last 30 days</option>
              <option value="90">Last 90 days</option>
              <option value="all">All loaded posts</option>
            </select>
          </label>
        </section>

        {error && (
          <div role="alert" className="status-banner status-banner-error rounded-xl px-4 py-3 text-sm">
            {error}
          </div>
        )}

        <section className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Combined analytics">
          {[
            { label: "Followers + subscribers", value: summary.audience, icon: UsersRound },
            { label: "Views on loaded posts", value: summary.views, icon: Eye },
            { label: "Likes + comments", value: summary.interactions, icon: Heart },
            { label: "Posts in period", value: summary.posts, icon: BarChart3 },
          ].map(({ label, value, icon: Icon }) => (
            <article key={label} className="app-card min-w-0 p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-[var(--muted)]">{label}</p>
                <Icon className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-300" aria-hidden="true" />
              </div>
              <p className="mt-2 text-2xl font-bold tabular-nums">{loading ? "…" : formatNumber(value)}</p>
            </article>
          ))}
        </section>

        <p className="text-xs text-[var(--muted)]">
          Audience is the sum of reported account followers/subscribers and may include the same people on multiple platforms.
          Post metrics use up to the latest 100 cached posts per platform. Views are shown only when the platform API provides them.
        </p>

        <section aria-labelledby="platform-performance">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <h2 id="platform-performance" className="text-lg font-bold">Individual platforms</h2>
              <p className="text-sm text-[var(--muted)]">Compare audience size and post performance.</p>
            </div>
            <Link href="/profile#profile-connections" className="shrink-0 text-sm font-semibold text-emerald-700 hover:underline dark:text-emerald-300">
              Manage connections
            </Link>
          </div>
          {loading && !data ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {[0, 1, 2, 3].map((item) => (
                <div key={item} className="app-card h-44 animate-pulse bg-[var(--surface-muted)]" />
              ))}
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {platformRows.map((platform) => {
                const views = postViews(platform.filteredPosts);
                const interactions = postInteractions(platform.filteredPosts);
                const width = views === null ? 0 : (views / maxPlatformViews) * 100;
                return (
                  <article key={platform.platform} className="app-card min-w-0 p-4">
                    <div className="flex items-center gap-2">
                      <PlatformIcon platform={platform.platform} className="h-6 w-6" />
                      <div className="min-w-0 flex-1">
                        <h3 className="truncate font-semibold">{displayPlatform(platform.platform)}</h3>
                        <p className="truncate text-xs text-[var(--muted)]">
                          {platform.connected ? platform.accountName : "Not connected"}
                        </p>
                      </div>
                      {!platform.connected && (
                        <Link href="/profile#profile-connections" className="text-xs font-semibold text-emerald-700 hover:underline dark:text-emerald-300">
                          Connect
                        </Link>
                      )}
                    </div>
                    {platform.connected ? (
                      <>
                        <div className="mt-4 grid grid-cols-2 gap-3">
                          <Metric label={platform.audienceLabel} value={platform.audienceCount} />
                          <Metric label="Views on loaded posts" value={views} />
                          <Metric label="Likes + comments" value={interactions} />
                          <Metric label="Posts in period" value={platform.filteredPosts.length} />
                        </div>
                        <div className="mt-4 h-2 overflow-hidden rounded-full bg-[var(--surface-muted)]" aria-label={`${displayPlatform(platform.platform)} recent post views`}>
                          <div
                            className="h-full rounded-full bg-emerald-600 transition-[width]"
                            style={{ width: `${width}%` }}
                          />
                        </div>
                        {platform.platform === "youtube" && platform.lifetimeViews !== null && (
                          <p className="mt-2 text-xs text-[var(--muted)]">
                            Channel lifetime views: {formatNumber(platform.lifetimeViews)}
                          </p>
                        )}
                        {platform.platform === "tiktok" && platform.lifetimeLikes !== null && (
                          <p className="mt-2 text-xs text-[var(--muted)]">
                            Account lifetime likes: {formatNumber(platform.lifetimeLikes)}
                          </p>
                        )}
                        {platform.publishedContentCount !== null && (
                          <p className="mt-2 text-xs text-[var(--muted)]">
                            Published videos: {formatNumber(platform.publishedContentCount)}
                          </p>
                        )}
                        {(platform.platform === "facebook" || platform.platform === "instagram") && (
                          <p className="mt-2 text-xs text-[var(--muted)]">
                            Meta post views aren’t available through the current connection; likes and comments are shown when provided.
                          </p>
                        )}
                        {platform.accountError && (
                          <div className="mt-3 text-xs text-amber-700 dark:text-amber-300">
                            <p>{platform.accountError}</p>
                            {platform.platform === "tiktok" && platform.accountError.includes("user.info.stats") && (
                              <Link href="/api/connect/tiktok" className="mt-1 inline-block font-semibold underline">
                                Reconnect TikTok
                              </Link>
                            )}
                          </div>
                        )}
                        {platform.postsError && (
                          <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">{platform.postsError}</p>
                        )}
                      </>
                    ) : (
                      <p className="mt-4 text-sm text-[var(--muted)]">Connect this account to load its analytics.</p>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <section aria-labelledby="top-posts">
          <div className="mb-3">
            <h2 id="top-posts" className="text-lg font-bold">Recent posts</h2>
            <p className="text-sm text-[var(--muted)]">Posts with available view counts appear first.</p>
          </div>
          <div className="app-card overflow-hidden">
            {topPosts.length === 0 ? (
              <p className="p-5 text-sm text-[var(--muted)]">
                {loading ? "Loading recent posts..." : "No posts were found for this period. Try a wider date range or refresh."}
              </p>
            ) : (
              <ul className="divide-y divide-[var(--border)]">
                {topPosts.map((post) => (
                  <li key={`${post.platform}:${post.id}`} className="flex min-w-0 items-center gap-3 p-3 sm:p-4">
                    <PlatformIcon platform={post.platform} className="h-6 w-6 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{post.caption || `${displayPlatform(post.platform)} post`}</p>
                      <p className="mt-1 text-xs text-[var(--muted)]">
                        {Number.isFinite(Date.parse(post.publishedAt))
                          ? new Date(post.publishedAt).toLocaleDateString()
                          : "Date unavailable"}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1 text-sm tabular-nums text-[var(--muted)]" title="Views reported by the platform">
                      <Eye className="h-4 w-4" aria-hidden="true" />
                      {formatNumber(post.viewCount)}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
        {data?.updatedAt && (
          <p className="flex items-center justify-end gap-1 text-xs text-[var(--muted)]">
            <RefreshCw className="h-3 w-3" aria-hidden="true" />
            Updated {new Date(data.updatedAt).toLocaleString()}
          </p>
        )}
      </div>
    </main>
  );
}

function Metric({ label, value }: { label: string; value: number | null | undefined }) {
  return (
    <div className="min-w-0">
      <p className="truncate text-xs text-[var(--muted)]">{label}</p>
      <p className="mt-0.5 truncate text-base font-semibold tabular-nums">{formatNumber(value)}</p>
    </div>
  );
}
