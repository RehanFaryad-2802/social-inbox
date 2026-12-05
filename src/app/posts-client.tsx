"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { AlertCircle, ExternalLink, Filter, Heart, MessageCircle, RefreshCw, X } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import AuthButtons from "@/components/auth-buttons";
import ConnectAccountsEmptyState from "@/components/connect-accounts-empty-state";
import DropdownMenu from "@/components/dropdown-menu";
import PostDetail from "@/components/post-detail";
import NoticeInfo from "@/components/notice-info";
import PlatformIcon from "@/components/platform-icon";
import { readClientCache, writeClientCache } from "@/lib/client-cache";
import { defaultFilterDefaults, type SavedPostFilters } from "@/lib/app-settings";
import { useFilterDefaults } from "@/lib/use-filter-defaults";
import { getNoticeById } from "@/lib/notices";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { InboxMessage, PlatformName, SocialPost } from "@/lib/platforms/types";

type PostsResponse = {
  posts: SocialPost[];
  connected: PlatformName[];
  errors: Array<{ platform: PlatformName; message: string; reconnect?: boolean }>;
  nextCursor: string | null;
  lastUpdated?: string;
  cacheError?: string;
};

type InboxResponse = {
  messages: InboxMessage[];
  errors: Array<{ platform: PlatformName; message: string; kind?: "notice" }>;
  stateError?: string;
  nextCursor?: string | null;
};

type PlatformFilter = "all" | Exclude<PlatformName, "gmail">;
type PostTypeFilter = "all" | "video" | "image" | "text";
type DateFilter = "all" | "today" | "7days" | "30days";
type SortOrder = "newest" | "oldest";
type PostFilters = SavedPostFilters;

const platformFilters: Array<{ value: PlatformFilter; label: string }> = [
  { value: "all", label: "All" },
  { value: "youtube", label: "YouTube" },
  { value: "facebook", label: "Facebook" },
  { value: "instagram", label: "Instagram" },
  { value: "tiktok", label: "TikTok" },
];
const defaultPostFilters = defaultFilterDefaults.posts;
const postDateFilters = [
  { value: "all", label: "Any time" },
  { value: "today", label: "Today" },
  { value: "7days", label: "Last 7 days" },
  { value: "30days", label: "Last 30 days" },
] as const;

function postKey(post: Pick<SocialPost, "platform" | "id">) {
  return `${post.platform}:${post.id}`;
}

function formatTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date unavailable" : date.toLocaleDateString();
}

export default function PostsClient({
  initialPost,
}: {
  initialPost: { id: string; platform: PlatformName } | null;
}) {
  const { data: session, status } = useSession();
  const userId = session?.user?.id;
  const filterDefaults = useFilterDefaults(userId, "posts");
  const [posts, setPosts] = useState<SocialPost[]>([]);
  const [connected, setConnected] = useState<PlatformName[]>([]);
  const [errors, setErrors] = useState<PostsResponse["errors"]>([]);
  const [comments, setComments] = useState<InboxMessage[]>([]);
  const [commentErrors, setCommentErrors] = useState<string[]>([]);
  const [commentStateError, setCommentStateError] = useState("");
  const [pageError, setPageError] = useState("");
  const [cacheError, setCacheError] = useState("");
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [refreshIntervalMinutes, setRefreshIntervalMinutes] = useState(5);
  const [cacheEnabled, setCacheEnabled] = useState(
    () => typeof window === "undefined" || window.localStorage.getItem("social-inbox-cache-enabled") !== "false",
  );
  const serverPostsLoaded = useRef(false);
  const [filters, setFilters] = useState<PostFilters>(defaultPostFilters);
  const [draftFilters, setDraftFilters] = useState<PostFilters>(defaultPostFilters);
  const [filtersReady, setFiltersReady] = useState(false);
  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false);
  const [unreadPostKeys, setUnreadPostKeys] = useState<Set<string> | null>(null);
  const [unreadFilterLoading, setUnreadFilterLoading] = useState(false);
  const [unreadFilterError, setUnreadFilterError] = useState("");
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadingComments, setLoadingComments] = useState(false);
  const [loadingMoreComments, setLoadingMoreComments] = useState(false);
  const [hasLoadedPosts, setHasLoadedPosts] = useState(false);
  const [selectedPostKey, setSelectedPostKey] = useState<string | null>(
    initialPost ? `${initialPost.platform}:${initialPost.id}` : null,
  );
  const [expandedCaptions, setExpandedCaptions] = useState<Record<string, boolean>>({});
  const [pageCursorByPost, setPageCursorByPost] = useState<Record<string, string>>({});
  const [commentCursorByPost, setCommentCursorByPost] = useState<Record<string, string | null>>({});
  const loadedCommentPosts = useRef(new Set<string>());
  const postListRef = useRef<HTMLElement>(null);
  const [gridColumns, setGridColumns] = useState(1);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("social-inbox-post-filters");
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<PostFilters>;
        const restored: PostFilters = {
          platform: platformFilters.some((item) => item.value === parsed.platform)
            ? parsed.platform as PlatformFilter
            : "all",
          type: ["all", "video", "image", "text"].includes(parsed.type ?? "")
            ? parsed.type as PostTypeFilter
            : "all",
          date: postDateFilters.some((item) => item.value === parsed.date)
            ? parsed.date as DateFilter
            : "all",
          sort: parsed.sort === "oldest" ? "oldest" : "newest",
          unreadCommentsOnly: parsed.platform !== "tiktok" && parsed.unreadCommentsOnly === true,
        };
        setFilters(restored);
        setDraftFilters(restored);
      }
    } catch (error) {
      console.error("Could not restore post filters:", error);
    } finally {
      setFiltersReady(true);
    }
  }, []);

  useEffect(() => {
    if (!filtersReady || !filterDefaults.ready || !filterDefaults.hasSavedDefault) return;
    const savedFilters = filterDefaults.defaultFilters;
    const normalized = savedFilters.platform === "tiktok"
      ? { ...savedFilters, unreadCommentsOnly: false }
      : savedFilters;
    setFilters(normalized);
    setDraftFilters(normalized);
  }, [
    filterDefaults.defaultFilters,
    filterDefaults.hasSavedDefault,
    filterDefaults.ready,
    filtersReady,
  ]);

  useEffect(() => {
    if (filtersReady) {
      window.localStorage.setItem("social-inbox-post-filters", JSON.stringify(filters));
    }
  }, [filters, filtersReady]);

  const loadPosts = useCallback(async (cursor: string | null = null, force = false) => {
    const firstPage = cursor === null;
    if (firstPage) setLoading(true);
    else setLoadingMore(true);
    setPageError("");
    try {
      const query = new URLSearchParams();
      if (cursor) query.set("cursor", cursor);
      if (force) query.set("refresh", "1");
      const response = await fetch(`/api/posts${query.size ? `?${query.toString()}` : ""}`, {
        cache: "no-store",
      });
      const result = await response.json() as PostsResponse & { error?: string };
      if (!response.ok) throw new Error(result.error || "Could not load posts.");
      if (firstPage) setHasLoadedPosts(true);
      if (firstPage) serverPostsLoaded.current = true;
      setPosts((current) =>
        firstPage
          ? result.posts
          : [...new Map([...current, ...result.posts].map((post) => [postKey(post), post])).values()],
      );
      setConnected(result.connected);
      setErrors(result.errors);
      setNextCursor(result.nextCursor);
      if (result.cacheError) setCacheError(result.cacheError);
      setPageCursorByPost((current) => {
        const updated = { ...current };
        for (const post of result.posts) updated[postKey(post)] = cursor ?? "";
        return updated;
      });
      setLastUpdated(Date.parse(result.lastUpdated ?? "") || Date.now());
      if (userId && cacheEnabled) {
        void writeClientCache(userId, "posts", result).catch((error: unknown) => {
          setCacheError(error instanceof Error ? error.message : "Could not save posts to this device.");
        });
      }
    } catch (error) {
      setPageError(error instanceof Error ? error.message : "Could not load posts.");
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [userId, cacheEnabled]);

  const loadComments = useCallback(async (
    post: SocialPost,
    cursor: string | null = null,
    force = false,
  ) => {
    if (post.platform === "tiktok") {
      setComments((current) => current.filter(
        (message) => message.platform !== "tiktok" || message.postId !== post.id,
      ));
      setCommentCursorByPost((current) => ({ ...current, [postKey(post)]: null }));
      setLoadingComments(false);
      setLoadingMoreComments(false);
      loadedCommentPosts.current.add(postKey(post));
      return;
    }
    if (cursor) setLoadingMoreComments(true);
    else setLoadingComments(true);
    setCommentErrors([]);
    try {
      if (userId && cacheEnabled) {
        const cached = await readClientCache<InboxResponse>(
          userId,
          `comments:${postKey(post)}`,
        );
        if (cached) {
          setComments((current) => [
            ...current.filter((message) => message.postId !== post.id),
            ...cached.data.messages.filter((message) => message.postId === post.id),
          ]);
        }
      }
      const query = new URLSearchParams({
        type: "comments",
        postId: post.id,
        postPlatform: post.platform,
      });
      if (cursor) query.set("cursor", cursor);
      if (force) query.set("refresh", "1");
      const response = await fetch(`/api/inbox?${query.toString()}`, { cache: "no-store" });
      const result = await response.json() as InboxResponse & { error?: string };
      if (!response.ok) throw new Error(result.error || "Could not load post comments.");
      setComments((current) => cursor
        ? [...new Map([...current, ...result.messages].map((message) => [
            `${message.platform}:${message.id}`,
            message,
          ])).values()]
        : [
            ...current.filter((message) => message.postId !== post.id),
            ...result.messages.filter((message) => message.type === "comment"),
          ]);
      setCommentCursorByPost((current) => ({
        ...current,
        [postKey(post)]: result.nextCursor ?? null,
      }));
      loadedCommentPosts.current.add(postKey(post));
      setCommentErrors(
        result.errors
          .map((error) => `${error.platform}: ${error.message}`),
      );
      setCommentStateError(result.stateError ?? "");
      if (userId && cacheEnabled) {
        void writeClientCache(userId, `comments:${postKey(post)}`, result).catch((error: unknown) => {
          setCacheError(error instanceof Error ? error.message : "Could not save comments to this device.");
        });
      }
    } catch (error) {
      setCommentErrors([
        error instanceof Error ? error.message : "Could not load post comments.",
      ]);
    } finally {
      if (!cursor) setLoadingComments(false);
      else setLoadingMoreComments(false);
    }
  }, [userId, cacheEnabled]);

  const selectedPost = useMemo(
    () => posts.find((post) => postKey(post) === selectedPostKey) ?? null,
    [posts, selectedPostKey],
  );

  useEffect(() => {
    if (status !== "authenticated") return;
    if (session?.user?.id) {
      let active = true;
      void fetch("/api/settings", { cache: "no-store" })
        .then(async (response) => {
          if (!response.ok) return;
          const result = await response.json();
          if (active) {
            if (Number.isInteger(result.settings?.refreshIntervalMinutes)) {
              setRefreshIntervalMinutes(result.settings.refreshIntervalMinutes);
            }
            if (typeof result.settings?.cacheEnabled === "boolean") {
              setCacheEnabled(result.settings.cacheEnabled);
              window.localStorage.setItem("social-inbox-cache-enabled", String(result.settings.cacheEnabled));
            }
          }
        })
        .catch(() => undefined);
      if (cacheEnabled) {
        void readClientCache<PostsResponse>(session.user.id, "posts").then((postsCache) => {
          if (!active || serverPostsLoaded.current) return;
          if (postsCache) {
            setPosts(postsCache.data.posts);
            setConnected(postsCache.data.connected);
            setErrors(postsCache.data.errors);
            setNextCursor(postsCache.data.nextCursor);
            setHasLoadedPosts(true);
            setLastUpdated(Date.parse(postsCache.data.lastUpdated ?? "") || postsCache.savedAt);
          }
        }).catch((error: unknown) => {
          if (active) setCacheError(error instanceof Error ? error.message : "Could not read this device's cache.");
        });
      }
      const timer = window.setTimeout(() => void loadPosts(), 0);
      return () => {
        active = false;
        window.clearTimeout(timer);
      };
    }
    const timer = window.setTimeout(() => void loadPosts(), 0);
    return () => window.clearTimeout(timer);
  }, [status, session?.user?.id, cacheEnabled, loadPosts]);

  useEffect(() => {
    if (status !== "authenticated" || refreshIntervalMinutes === 0) return;
    const timer = window.setInterval(() => {
      void loadPosts(null, true);
    }, refreshIntervalMinutes * 60_000);
    return () => window.clearInterval(timer);
  }, [status, refreshIntervalMinutes, loadPosts]);

  useEffect(() => {
    const updateColumns = () => {
      setGridColumns(window.innerWidth >= 1024 ? 3 : window.innerWidth >= 640 ? 2 : 1);
    };
    updateColumns();
    window.addEventListener("resize", updateColumns);
    return () => window.removeEventListener("resize", updateColumns);
  }, []);

  useEffect(() => {
    if (!selectedPost) return;
    const key = postKey(selectedPost);
    if (loadedCommentPosts.current.has(key)) return;
    void loadComments(selectedPost);
  }, [selectedPost, loadComments]);

  useEffect(() => {
    if (!selectedPostKey || selectedPost || loading || loadingMore || !nextCursor) return;
    const timer = window.setTimeout(() => void loadPosts(nextCursor), 0);
    return () => window.clearTimeout(timer);
  }, [loadPosts, loading, loadingMore, nextCursor, selectedPost, selectedPostKey]);

  const filteredPosts = useMemo(() => {
    const now = Date.now();
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const cutoff = filters.date === "today"
      ? startOfToday.getTime()
      : filters.date === "7days"
        ? now - 7 * 24 * 60 * 60 * 1000
        : filters.date === "30days"
          ? now - 30 * 24 * 60 * 60 * 1000
          : null;
    return posts.filter((post) => {
      const isText = post.mediaType !== "video" &&
        !post.mediaUrl &&
        !post.thumbnailUrl &&
        !post.carouselItems?.length;
      const matchesType = filters.type === "all" ||
        (filters.type === "text" && isText) ||
        (filters.type === "video" && post.mediaType === "video") ||
        (filters.type === "image" && !isText && post.mediaType !== "video");
      return (
        (filters.platform === "all" || post.platform === filters.platform) &&
        matchesType &&
        (!filters.unreadCommentsOnly ||
          filters.platform === "tiktok" ||
          Boolean(unreadPostKeys?.has(postKey(post)))) &&
        (cutoff === null || (Date.parse(post.publishedAt) || 0) >= cutoff)
      );
    }).sort((a, b) => {
      const difference = (Date.parse(a.publishedAt) || 0) - (Date.parse(b.publishedAt) || 0);
      return filters.sort === "newest" ? -difference : difference;
    });
  }, [filters, posts, unreadPostKeys]);
  const platformCounts = useMemo(() => ({
    all: posts.length,
    youtube: posts.filter((post) => post.platform === "youtube").length,
    facebook: posts.filter((post) => post.platform === "facebook").length,
    instagram: posts.filter((post) => post.platform === "instagram").length,
    tiktok: posts.filter((post) => post.platform === "tiktok").length,
  }), [posts]);
  const activeFilterCount = [
    filters.platform !== "all",
    filters.type !== "all",
    filters.date !== "all",
    filters.sort !== "newest",
    filters.unreadCommentsOnly && filters.platform !== "tiktok",
  ].filter(Boolean).length;
  function updateFilters(nextFilters: PostFilters) {
    const normalized = nextFilters.platform === "tiktok"
      ? { ...nextFilters, unreadCommentsOnly: false }
      : nextFilters;
    setFilters(normalized);
    setDraftFilters(normalized);
  }

  const postRows = useMemo(() => {
    const rows: SocialPost[][] = [];
    for (let index = 0; index < filteredPosts.length; index += gridColumns) {
      rows.push(filteredPosts.slice(index, index + gridColumns));
    }
    return rows;
  }, [filteredPosts, gridColumns]);
  const postVirtualizer = useVirtualizer({
    count: postRows.length,
    getScrollElement: () => postListRef.current,
    estimateSize: () => 460,
    overscan: 3,
  });
  const selectedComments = useMemo(
    () => selectedPost
      ? comments.filter(
          (comment) =>
            comment.platform === selectedPost.platform &&
            comment.postId === selectedPost.id,
        )
      : [],
    [comments, selectedPost],
  );

  const updateComment = useCallback((updated: InboxMessage) => {
    setComments((current) =>
      current.map((message) =>
        message.id === updated.id && message.platform === updated.platform
          ? updated
          : message,
      ),
    );
  }, []);

  const removeComment = useCallback((removed: InboxMessage) => {
    setComments((current) =>
      current.filter(
        (message) =>
          message.id !== removed.id || message.platform !== removed.platform,
      ),
    );
  }, []);

  async function refreshPostMedia(post: SocialPost) {
    const cursor = pageCursorByPost[postKey(post)] ?? "";
    const query = new URLSearchParams({ refresh: "1" });
    if (cursor) query.set("cursor", cursor);
    const response = await fetch(`/api/posts?${query.toString()}`, { cache: "no-store" });
    const result = await response.json() as PostsResponse & { error?: string };
    if (!response.ok) throw new Error(result.error || "Could not refresh post media.");
    const refreshed = result.posts.find((item) => item.id === post.id && item.platform === post.platform);
    if (!refreshed) throw new Error("Could not refresh this media. Try again later.");
    setPosts((current) => current.map((item) => postKey(item) === postKey(refreshed) ? refreshed : item));
    return refreshed;
  }

  const loadUnreadCommentPostKeys = useCallback(async () => {
    setUnreadFilterLoading(true);
    setUnreadFilterError("");
    try {
      const unreadKeys = new Set<string>();
      let cursor: string | null = null;
      do {
        const query = new URLSearchParams({ type: "comments" });
        if (cursor) query.set("cursor", cursor);
        const response = await fetch(`/api/inbox?${query.toString()}`, { cache: "no-store" });
        const result = await response.json() as InboxResponse & { error?: string };
        if (!response.ok) throw new Error(result.error || "Could not load unread comments.");
        if (result.errors.length > 0) throw new Error(result.errors[0].message);
        for (const comment of result.messages) {
          if (comment.postId && !comment.isRead) {
            unreadKeys.add(`${comment.platform}:${comment.postId}`);
          }
        }
        cursor = result.nextCursor ?? null;
      } while (cursor);
      setUnreadPostKeys(unreadKeys);
    } catch (error) {
      setUnreadFilterError(error instanceof Error ? error.message : "Could not load unread comments.");
    } finally {
      setUnreadFilterLoading(false);
    }
  }, []);

  useEffect(() => {
    if (
      filtersReady &&
      filters.unreadCommentsOnly &&
      filters.platform !== "tiktok" &&
      unreadPostKeys === null
    ) {
      void loadUnreadCommentPostKeys();
    }
  }, [filters.platform, filters.unreadCommentsOnly, filtersReady, loadUnreadCommentPostKeys, unreadPostKeys]);

  return (
    <main
      ref={postListRef}
      className="h-[calc(100dvh-108px-env(safe-area-inset-bottom))] overflow-x-clip overflow-y-auto overscroll-contain bg-[var(--background)] pb-16 text-[var(--foreground)] sm:pb-0"
    >
      <div className="mx-auto max-w-7xl px-3 py-3 sm:px-5 sm:py-5">
        {status === "loading" ? (
          <div className="animate-pulse space-y-3" aria-label="Loading posts">
            <div className="h-7 w-40 rounded bg-slate-200" />
            <div className="h-48 rounded-xl bg-white" />
          </div>
        ) : !session ? (
          <section className="mx-auto mt-12 max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h1 className="text-2xl font-bold text-slate-950">Sign in to Social Inbox</h1>
            <p className="mt-2 text-sm text-slate-600">Connect your social accounts to see your posts.</p>
            <div className="mt-5"><AuthButtons /></div>
          </section>
        ) : (
          <>
            <div className="mb-1 flex min-w-0 items-center justify-between gap-2">
              <div className="flex min-w-0 items-baseline gap-2">
                <h1 className="shrink-0 text-xl font-bold text-[var(--foreground)]">Posts</h1>
                {lastUpdated !== null && (
                  <span className="truncate text-[11px] text-[var(--muted)]">
                    Last updated {new Date(lastUpdated).toLocaleTimeString()}
                  </span>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1 overflow-visible">
                <button
                  type="button"
                  onClick={() => {
                    setDraftFilters(filters);
                    setFilterDrawerOpen(true);
                  }}
                  aria-label={`Open filters${activeFilterCount ? `, ${activeFilterCount} active` : ""}`}
                  aria-expanded={filterDrawerOpen}
                  className="relative inline-flex h-10 w-10 shrink-0 items-center justify-center overflow-visible rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--foreground)] md:hidden"
                >
                  <Filter className="h-4 w-4" aria-hidden="true" />
                  {activeFilterCount > 0 && (
                    <span className="absolute right-0 top-0 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-emerald-700 px-1 text-[10px] font-bold text-white ring-2 ring-[var(--surface)]">
                      {activeFilterCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void loadPosts(null, true);
                    if (selectedPost) {
                      loadedCommentPosts.current.delete(postKey(selectedPost));
                      void loadComments(selectedPost, null, true);
                    }
                  }}
                  aria-label="Refresh posts"
                  title="Refresh posts"
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--foreground)]"
                >
                  <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
                </button>
              </div>
            </div>
            <p className="mb-3 text-xs text-[var(--muted)]">Posts and videos from your connected accounts.</p>

            <div className="grid gap-5 md:grid-cols-[220px_minmax(0,1fr)]">
              <aside className="hidden self-start md:sticky md:top-2 md:block">
                <PostsFilterSidebar
                  filters={draftFilters}
                  counts={platformCounts}
                  onChange={updateFilters}
                  onReset={() => updateFilters(defaultPostFilters)}
                  onSaveAsDefault={() => void filterDefaults.saveDefault(draftFilters)}
                  onResetToDefault={() => updateFilters(filterDefaults.defaultFilters)}
                  defaultLabel={JSON.stringify(draftFilters) === JSON.stringify(filterDefaults.defaultFilters) ? "Default filter" : "Modified"}
                  savingDefault={filterDefaults.saving}
                  defaultError={filterDefaults.error}
                />
              </aside>
              <section className="min-w-0">
            {cacheError && (
              <p role="status" className="mb-3 break-words rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                Cache notice: {cacheError}
              </p>
            )}
            {pageError && (
              <p role="alert" className="mb-4 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm text-rose-800">
                {pageError}
              </p>
            )}
            {hasLoadedPosts && selectedPostKey && !selectedPost && !loading && !loadingMore && !nextCursor && (
              <p role="alert" className="mb-4 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm text-rose-800">
                That post could not be found in your connected accounts.
              </p>
            )}
            {commentErrors.map((error) => (
              <p key={error} role="alert" className="mb-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                Comments: {error}
              </p>
            ))}
            {commentStateError && (
              <p role="alert" className="mb-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                {commentStateError}
              </p>
            )}
            {unreadFilterError && filters.unreadCommentsOnly && filters.platform !== "tiktok" && (
              <p role="alert" className="mb-2 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                Unread comments filter: {unreadFilterError}
              </p>
            )}
            {unreadFilterLoading && filters.unreadCommentsOnly && (
              <p role="status" className="mb-2 text-xs text-[var(--muted)]">Loading unread comment counts...</p>
            )}

            {errors.map((error, index) => (
              <div key={`${error.platform}-${index}`} role="alert" className="mb-2 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span><strong className="capitalize">{error.platform}:</strong> {error.message}</span>
                {error.reconnect && (
                  <a
                    href={error.platform === "tiktok" ? "/api/connect/tiktok" : "/api/connect/google"}
                    className="font-semibold underline"
                  >
                    Reconnect
                  </a>
                )}
              </div>
            ))}

            {loading && posts.length === 0 ? (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label="Loading posts">
                {Array.from({ length: 6 }, (_, index) => (
                  <div key={index} className="animate-pulse overflow-hidden rounded-xl border border-slate-200 bg-white">
                    <div className="aspect-video bg-slate-200" />
                    <div className="space-y-3 p-4">
                      <div className="h-4 w-1/3 rounded bg-slate-200" />
                      <div className="h-4 rounded bg-slate-200" />
                      <div className="h-4 w-2/3 rounded bg-slate-200" />
                    </div>
                  </div>
                ))}
              </div>
            ) : posts.length === 0 ? (
              connected.length === 0
                ? <ConnectAccountsEmptyState destination="posts" />
                : (
                    <section className="app-card px-4 py-12 text-center">
                      <MessageCircle className="mx-auto h-8 w-8 text-[var(--muted)]" />
                      <h2 className="mt-3 font-semibold text-[var(--foreground)]">No posts found</h2>
                      <p className="mt-1 text-sm text-[var(--muted)]">We could not find posts on the connected accounts.</p>
                    </section>
                  )
            ) : filteredPosts.length === 0 ? (
              <section className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-12 text-center text-sm text-slate-500">
                No posts match these filters in the loaded pages.
              </section>
            ) : (
              <div className="min-h-[360px] overflow-visible">
                <div style={{ height: postVirtualizer.getTotalSize(), width: "100%", position: "relative" }}>
                {postVirtualizer.getVirtualItems().map((virtualRow) => (
                  <div
                    key={virtualRow.key}
                    ref={postVirtualizer.measureElement}
                    data-index={virtualRow.index}
                    className="pb-4"
                    style={{
                      position: "absolute",
                      top: 0,
                      left: 0,
                      width: "100%",
                      transform: `translateY(${virtualRow.start}px)`,
                    }}
                  >
                    <div className="grid gap-4" style={{ gridTemplateColumns: `repeat(${gridColumns}, minmax(0, 1fr))` }}>
                {postRows[virtualRow.index].map((post) => {
                  const postComments = comments.filter(
                    (comment) => comment.platform === post.platform && comment.postId === post.id,
                  );
                  const unreadComments = postComments.filter(
                    (comment) => !comment.isRead && !(comment.type === "dm" && comment.senderName === "You"),
                  ).length;
                  const commentCount = Math.max(post.commentCount ?? 0, postComments.length);
                  const caption = post.caption || "No caption";
                  const expanded = Boolean(expandedCaptions[postKey(post)]);
                  return (
                    <article key={postKey(post)} className="relative overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                      <DropdownMenu
                        label={`More actions for ${post.platform} post`}
                        closeKey={JSON.stringify(filters)}
                        containerClassName="absolute right-2 top-2 z-20"
                        triggerClassName="bg-white/90 text-slate-700 shadow-sm hover:bg-white"
                      >
                        <a
                          role="menuitem"
                          href={post.permalink}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs hover:bg-[var(--surface-muted)]"
                        >
                          <ExternalLink className="h-3.5 w-3.5" /> Open original post
                        </a>
                      </DropdownMenu>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedPostKey(postKey(post));
                          window.history.replaceState(null, "", "/");
                        }}
                        className="block w-full text-left"
                      >
                        <div className="relative aspect-video bg-slate-100">
                          {post.thumbnailUrl ? (
                            <Image
                              src={post.thumbnailUrl}
                              alt=""
                              width={640}
                              height={360}
                              unoptimized
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="grid h-full place-items-center text-sm text-slate-400">Media preview unavailable</div>
                          )}
                          {post.mediaType === "video" && (
                            <span className="absolute bottom-2 right-2 rounded bg-black/70 px-2 py-1 text-xs font-semibold text-white">Video</span>
                          )}
                          {post.mediaType === "carousel" && (
                            <span className="absolute bottom-2 right-2 rounded bg-black/70 px-2 py-1 text-xs font-semibold text-white">Carousel</span>
                          )}
                        </div>
                        <div className="p-4">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-2 text-xs font-semibold capitalize text-slate-600">
                              <PlatformIcon platform={post.platform} /> {post.platform}
                            </span>
                            <time className="text-xs text-slate-400">{formatTime(post.publishedAt)}</time>
                          </div>
                          <p className={`mt-3 whitespace-pre-wrap break-words text-sm text-slate-800 ${expanded ? "" : "line-clamp-2"}`}>
                            {caption}
                          </p>
                          <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-slate-500">
                            {post.likeCount !== undefined && (
                              <span className="inline-flex items-center gap-1"><Heart className="h-3.5 w-3.5" /> {post.likeCount.toLocaleString()}</span>
                            )}
                            {post.viewCount !== undefined && (
                              <span>{post.viewCount.toLocaleString()} views</span>
                            )}
                            <span className="inline-flex items-center gap-1">
                              <MessageCircle className="h-3.5 w-3.5" /> {commentCount.toLocaleString()}
                            </span>
                            {unreadComments > 0 && (
                              <span className="rounded-full bg-blue-600 px-2 py-0.5 font-bold text-white">
                                {unreadComments} unread
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                      {caption.length > 120 && (
                        <button
                          type="button"
                          onClick={() => setExpandedCaptions((current) => ({
                            ...current,
                            [postKey(post)]: !current[postKey(post)],
                          }))}
                          className="px-4 pb-3 text-xs font-semibold text-slate-500 hover:text-slate-900"
                        >
                          {expanded ? "less" : "more"}
                        </button>
                      )}
                    </article>
                  );
                })}
                    </div>
                  </div>
                ))}
                </div>
              </div>
            )}

            {nextCursor && (
              <div className="mt-6 text-center">
                <button
                  type="button"
                  onClick={() => void loadPosts(nextCursor)}
                  disabled={loadingMore}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50"
                >
                  {loadingMore ? "Loading..." : "Load more"}
                </button>
              </div>
            )}
            {loadingComments && <p className="sr-only">Loading comments for posts...</p>}
              </section>
            </div>
            {filterDrawerOpen && (
              <>
                <button
                  type="button"
                  aria-label="Close filters"
                  onClick={() => setFilterDrawerOpen(false)}
                  className="fixed inset-0 z-50 bg-slate-950/40 md:hidden"
                />
                <aside
                  role="dialog"
                  aria-modal="true"
                  aria-label="Post filters"
                  className="filter-drawer fixed inset-y-0 left-0 z-[60] w-[min(86vw,340px)] overflow-y-auto bg-[var(--background)] p-3 shadow-2xl md:hidden"
                >
                  <PostsFilterSidebar
                    mobile
                    filters={draftFilters}
                    counts={platformCounts}
                    onChange={updateFilters}
                    onClose={() => setFilterDrawerOpen(false)}
                    onReset={() => {
                      updateFilters(defaultPostFilters);
                      setFilterDrawerOpen(false);
                    }}
                    onSaveAsDefault={() => void filterDefaults.saveDefault(draftFilters)}
                    onResetToDefault={() => {
                      updateFilters(filterDefaults.defaultFilters);
                      setFilterDrawerOpen(false);
                    }}
                    defaultLabel={JSON.stringify(draftFilters) === JSON.stringify(filterDefaults.defaultFilters) ? "Default filter" : "Modified"}
                    savingDefault={filterDefaults.saving}
                    defaultError={filterDefaults.error}
                  />
                </aside>
              </>
            )}
          </>
        )}
      </div>
      <footer className="mx-auto flex w-full max-w-6xl gap-4 px-4 pb-6 text-xs text-slate-500">
        <Link href="/privacy" className="hover:text-slate-900">Privacy Policy</Link>
        <Link href="/terms" className="hover:text-slate-900">Terms of Service</Link>
        <Link href="/data-deletion" className="hover:text-slate-900">Data Deletion</Link>
      </footer>
      {selectedPost && (
        <PostDetail
          key={postKey(selectedPost)}
          post={selectedPost}
          comments={selectedComments}
          onClose={() => {
            setSelectedPostKey(null);
            window.history.replaceState(null, "", "/");
          }}
          onRefreshMedia={refreshPostMedia}
          onUpdateComment={updateComment}
          onRemoveComment={removeComment}
          loadingComments={loadingComments}
          hasMoreComments={Boolean(commentCursorByPost[postKey(selectedPost)])}
          loadingMoreComments={loadingMoreComments}
          onLoadMoreComments={() => {
            const cursor = commentCursorByPost[postKey(selectedPost)];
            if (cursor) void loadComments(selectedPost, cursor);
          }}
        />
      )}
    </main>
  );
}

function PostsFilterSidebar({
  filters,
  counts,
  onChange,
  onReset,
  onSaveAsDefault,
  onResetToDefault,
  defaultLabel,
  savingDefault,
  defaultError,
  onClose,
  mobile = false,
}: {
  filters: PostFilters;
  counts: Record<PlatformFilter, number>;
  onChange: (filters: PostFilters) => void;
  onReset: () => void;
  onSaveAsDefault: () => void;
  onResetToDefault: () => void;
  defaultLabel: string;
  savingDefault: boolean;
  defaultError: string;
  onClose?: () => void;
  mobile?: boolean;
}) {
  const platformLabels = new Map(platformFilters.map((item) => [item.value, item.label]));

  return (
    <div className="app-card p-3">
      <div className="mb-3 flex items-center justify-between border-b border-[var(--border)] pb-3">
        <h2 className="text-sm font-bold text-[var(--foreground)]">Filters</h2>
        {mobile && (
          <button type="button" onClick={onClose} aria-label="Close filters" className="rounded-full p-2 text-[var(--muted)] hover:bg-[var(--surface-muted)]">
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <FilterChoices
        title="Platform"
        selected={filters.platform}
        options={platformFilters.map((item) => ({
          value: item.value,
          label: platformLabels.get(item.value) ?? item.label,
          count: counts[item.value],
        }))}
        onChange={(platform) => onChange({ ...filters, platform })}
      />
      {filters.platform === "tiktok" && (
        <div className="mb-3"><NoticeInfo noticeId="tiktok-comments-unavailable" /></div>
      )}
      <FilterChoices
        title="Type"
        selected={filters.type}
        options={[
          { value: "all", label: "All types" },
          { value: "video", label: "Video" },
          { value: "image", label: "Image" },
          { value: "text", label: "Text" },
        ]}
        onChange={(type) => onChange({ ...filters, type })}
      />
      <label className="mb-3 block text-xs font-semibold text-[var(--muted)]">
        Date
        <select
          value={filters.date}
          onChange={(event) => onChange({ ...filters, date: event.target.value as DateFilter })}
          className="mt-1 block w-full min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-sm text-[var(--foreground)]"
        >
          {postDateFilters.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
        </select>
      </label>
      <label className="mb-4 block text-xs font-semibold text-[var(--muted)]">
        Sort
        <select
          value={filters.sort}
          onChange={(event) => onChange({ ...filters, sort: event.target.value as SortOrder })}
          className="mt-1 block w-full min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-sm text-[var(--foreground)]"
        >
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
        </select>
      </label>
      <label className="mb-4 flex items-start gap-2 text-sm text-[var(--foreground)]">
        <input
          type="checkbox"
          checked={filters.platform !== "tiktok" && filters.unreadCommentsOnly}
          onChange={(event) => onChange({ ...filters, unreadCommentsOnly: event.target.checked })}
          disabled={filters.platform === "tiktok"}
          className="mt-0.5 accent-emerald-700"
        />
        <span>Unread comments only</span>
      </label>
      <div className="mb-3 rounded-lg border border-[var(--border)] p-2.5">
        <p className="mb-2 text-[11px] font-semibold text-[var(--muted)]">{defaultLabel}</p>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={savingDefault}
            onClick={onSaveAsDefault}
            className="rounded-lg border border-[var(--border)] px-2 py-2 text-xs font-semibold disabled:opacity-50"
          >
            {savingDefault ? "Saving..." : "Save as default"}
          </button>
          <button
            type="button"
            onClick={onResetToDefault}
            className="rounded-lg border border-[var(--border)] px-2 py-2 text-xs font-semibold"
          >
            Reset to default
          </button>
        </div>
        {defaultError === getNoticeById("settings-device-only").message ? (
          <div role="status" className="mt-2"><NoticeInfo noticeId="settings-device-only" /></div>
        ) : defaultError ? (
          <p role="status" className="mt-2 break-words text-[11px] text-amber-700">{defaultError}</p>
        ) : null}
      </div>
      <div className="flex gap-2 border-t border-[var(--border)] pt-3">
        <button type="button" onClick={onReset} className="flex-1 rounded-lg border border-[var(--border)] px-3 py-2 text-sm font-semibold text-[var(--foreground)]">
          Reset
        </button>
      </div>
    </div>
  );
}

function FilterChoices<T extends string>({
  title,
  selected,
  options,
  onChange,
}: {
  title: string;
  selected: T;
  options: Array<{ value: T; label: string; count?: number }>;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="mb-3">
      <legend className="mb-1 text-xs font-semibold text-[var(--muted)]">{title}</legend>
      <div className="space-y-0.5">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            onClick={() => onChange(option.value)}
            aria-pressed={selected === option.value}
            className={`flex w-full min-w-0 items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-sm ${selected === option.value ? "bg-emerald-700 font-semibold text-white" : "text-[var(--foreground)] hover:bg-[var(--surface-muted)]"}`}
          >
            <span className="truncate">{option.label}</span>
            {option.count !== undefined && (
              <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${selected === option.value ? "bg-white/15" : "bg-[var(--surface-muted)] text-[var(--muted)]"}`}>
                {option.count}
              </span>
            )}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
