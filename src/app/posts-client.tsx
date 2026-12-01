"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { AlertCircle, Heart, MessageCircle, RefreshCw } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import AppNavigation from "@/components/app-navigation";
import AuthButtons from "@/components/auth-buttons";
import PostDetail from "@/components/post-detail";
import PlatformIcon from "@/components/platform-icon";
import { readClientCache, writeClientCache } from "@/lib/client-cache";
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

type PlatformFilter = "all" | PlatformName;

const platformFilters: Array<{ value: PlatformFilter; label: string }> = [
  { value: "all", label: "All" },
  { value: "youtube", label: "YouTube" },
  { value: "facebook", label: "Facebook" },
  { value: "instagram", label: "Instagram" },
];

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
  const [filter, setFilter] = useState<PlatformFilter>("all");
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
  const postListRef = useRef<HTMLDivElement>(null);
  const [gridColumns, setGridColumns] = useState(1);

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

  const filteredPosts = useMemo(
    () => posts.filter((post) => filter === "all" || post.platform === filter),
    [filter, posts],
  );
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

  return (
    <main className="min-h-screen bg-slate-50 pb-16 sm:pb-0">
      <AppNavigation email={session?.user?.email} />
      <div className="mx-auto max-w-6xl px-4 py-6">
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
            <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h1 className="text-2xl font-bold text-slate-950">Posts</h1>
                <p className="mt-1 text-sm text-slate-500">Posts and videos from your connected accounts.</p>
              </div>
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
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700"
              >
                <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
                Refresh
              </button>
              {lastUpdated !== null && (
                <span className="text-xs text-slate-500">
                  Last updated {new Date(lastUpdated).toLocaleTimeString()}
                </span>
              )}
            </div>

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

            <div className="mb-5 flex flex-wrap gap-2" aria-label="Filter posts by platform">
              {platformFilters.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  onClick={() => setFilter(item.value)}
                  aria-pressed={filter === item.value}
                  className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${
                    filter === item.value
                      ? "border-slate-950 bg-slate-950 text-white"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {errors.map((error, index) => (
              <div key={`${error.platform}-${index}`} role="alert" className="mb-2 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span><strong className="capitalize">{error.platform}:</strong> {error.message}</span>
                {error.reconnect && <a href="/api/connect/google" className="font-semibold underline">Reconnect</a>}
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
              <section className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-14 text-center">
                <MessageCircle className="mx-auto h-8 w-8 text-slate-400" />
                <h2 className="mt-3 font-semibold text-slate-800">
                  {connected.length === 0 ? "No accounts connected" : "No posts found"}
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  {connected.length === 0
                    ? "Connect YouTube, Facebook, or Instagram to see your posts here."
                    : "We could not find posts on the connected accounts."}
                </p>
                {connected.length === 0 && (
                  <a href="/connections" className="mt-4 inline-flex rounded-lg bg-slate-950 px-4 py-2 text-sm font-semibold text-white">
                    Manage connections
                  </a>
                )}
              </section>
            ) : filteredPosts.length === 0 ? (
              <section className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-12 text-center text-sm text-slate-500">
                No {filter} posts in the loaded pages.
              </section>
            ) : (
              <div ref={postListRef} className="min-h-[360px] max-h-[70dvh] overflow-y-auto overscroll-contain">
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
                    <article key={postKey(post)} className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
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
