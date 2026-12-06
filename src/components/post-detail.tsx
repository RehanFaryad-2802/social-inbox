"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import {
  Archive,
  ArrowLeft,
  ArrowRight,
  Copy,
  ExternalLink,
  EyeOff,
  Heart,
  MessageCircle,
  Star,
  Trash2,
  X,
} from "lucide-react";
import Avatar from "@/components/avatar";
import DropdownMenu from "@/components/dropdown-menu";
import NoticeInfo from "@/components/notice-info";
import PlatformIcon from "@/components/platform-icon";
import { useScrollLock } from "@/lib/use-scroll-lock";
import type {
  InboxMessage,
  InboxReply,
  SocialPost,
  SocialPostMedia,
} from "@/lib/platforms/types";

type SavedReply = { id: string; text: string };

function isUnread(message: InboxMessage) {
  return !message.isRead && !(message.type === "dm" && message.senderName === "You");
}

function formatTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString();
}

export default function PostDetail({
  post,
  comments,
  onClose,
  onRefreshMedia,
  onUpdateComment,
  onRemoveComment,
  loadingComments,
  hasMoreComments,
  loadingMoreComments,
  onLoadMoreComments,
}: {
  post: SocialPost;
  comments: InboxMessage[];
  onClose: () => void;
  onRefreshMedia: (post: SocialPost) => Promise<SocialPost | null>;
  onUpdateComment: (message: InboxMessage) => void;
  onRemoveComment: (message: InboxMessage) => void;
  loadingComments: boolean;
  hasMoreComments: boolean;
  loadingMoreComments: boolean;
  onLoadMoreComments: () => void;
}) {
  const [mediaIndex, setMediaIndex] = useState(0);
  const [mediaError, setMediaError] = useState(false);
  const [mediaLoading, setMediaLoading] = useState(false);
  const [actionError, setActionError] = useState("");
  const [savedReplies, setSavedReplies] = useState<SavedReply[]>([]);
  const [replyText, setReplyText] = useState<Record<string, string>>({});
  const [replyOpen, setReplyOpen] = useState<Record<string, boolean>>({});
  const [replying, setReplying] = useState<Record<string, boolean>>({});
  const [replyStatus, setReplyStatus] = useState<Record<string, string>>({});
  const [expandedComments, setExpandedComments] = useState<Record<string, boolean>>({});
  useScrollLock(true);

  const mediaItems = useMemo<SocialPostMedia[]>(() => {
    if (post.mediaType === "carousel" && post.carouselItems?.length) {
      return post.carouselItems;
    }
    return [{
      id: post.id,
      mediaType: post.mediaType === "video" ? "video" : "image",
      mediaUrl: post.mediaUrl,
      thumbnailUrl: post.thumbnailUrl,
    }];
  }, [post]);
  const activeMedia = mediaItems[Math.min(mediaIndex, mediaItems.length - 1)];

  useEffect(() => {
    let active = true;
    void fetch("/api/saved-replies", { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Could not load saved replies.");
        if (active) setSavedReplies(result.replies);
      })
      .catch((error: unknown) => {
        if (active) {
          setActionError(error instanceof Error ? error.message : "Could not load saved replies.");
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const unreadComments = comments.filter(isUnread);
    if (unreadComments.length === 0) return;
    let active = true;
    void fetch("/api/inbox/state", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "read",
        items: unreadComments.map((message) => ({
          platform: message.platform,
          id: message.id,
        })),
      }),
    })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Could not mark comments as read.");
        if (active) {
          unreadComments.forEach((message) =>
            onUpdateComment({ ...message, isRead: true }),
          );
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setActionError(error instanceof Error ? error.message : "Could not mark comments as read.");
        }
      });
    return () => {
      active = false;
    };
  }, [comments, onUpdateComment]);

  async function updateState(message: InboxMessage, action: "star" | "unstar" | "done" | "undone") {
    setActionError("");
    try {
      const response = await fetch("/api/inbox/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          items: [{ platform: message.platform, id: message.id }],
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not update comment status.");
      onUpdateComment({
        ...message,
        isStarred: action === "star" ? true : action === "unstar" ? false : message.isStarred,
        isDone: action === "done" ? true : action === "undone" ? false : message.isDone,
      });
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Could not update comment status.");
    }
  }

  async function performAction(message: InboxMessage, action: "hide" | "delete" | "like") {
    if ((action === "hide" || action === "delete") &&
      !window.confirm(`Are you sure you want to ${action} this comment on ${message.platform}?`)) {
      return;
    }
    setActionError("");
    try {
      const response = await fetch("/api/message-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, action }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || `Could not ${action} this comment.`);
      if (action === "hide" || action === "delete") onRemoveComment(message);
      else setReplyStatus((current) => ({ ...current, [message.id]: "Comment liked." }));
    } catch (error) {
      setActionError(error instanceof Error ? error.message : `Could not ${action} this comment.`);
    }
  }

  async function sendReply(message: InboxMessage) {
    const text = replyText[message.id]?.trim();
    if (!text) return;
    setReplying((current) => ({ ...current, [message.id]: true }));
    setReplyStatus((current) => ({ ...current, [message.id]: "" }));
    setActionError("");
    try {
      const response = await fetch("/api/reply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, text }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "The reply could not be sent.");
      const reply: InboxReply = result.reply ?? {
        id: `local-${Date.now()}`,
        senderName: "You",
        senderPhoto: "",
        text,
        time: new Date().toISOString(),
        isMe: true,
      };
      onUpdateComment({
        ...message,
        isReplied: true,
        replies: [...(message.replies ?? []), reply],
      });
      setReplyText((current) => ({ ...current, [message.id]: "" }));
      setReplyStatus((current) => ({ ...current, [message.id]: "Reply sent." }));
      const stateResponse = await fetch("/api/inbox/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "replied",
          items: [{ platform: message.platform, id: message.id }],
        }),
      });
      const stateResult = await stateResponse.json();
      if (!stateResponse.ok) {
        throw new Error(stateResult.error || "The reply was sent, but its inbox status could not be updated.");
      }
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "The reply could not be sent.");
    } finally {
      setReplying((current) => ({ ...current, [message.id]: false }));
    }
  }

  async function refreshMedia() {
    setMediaLoading(true);
    setMediaError(false);
    try {
      const refreshed = await onRefreshMedia(post);
      if (!refreshed) throw new Error("Could not refresh this media. Try again later.");
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Could not refresh this media.");
      setMediaError(true);
    } finally {
      setMediaLoading(false);
    }
  }

  function renderMedia() {
    if (!activeMedia) {
      return <div className="grid aspect-video place-items-center bg-slate-100 text-sm text-slate-500">Media unavailable</div>;
    }
    if (post.platform === "youtube" && post.videoId) {
      return (
        <iframe
          title={post.caption || "YouTube video"}
          src={`https://www.youtube.com/embed/${encodeURIComponent(post.videoId)}`}
          className="aspect-video w-full bg-black"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowFullScreen
        />
      );
    }
    if (post.platform === "facebook") {
      const plugin = post.mediaType === "video" ? "video" : "post";
      const src = `https://www.facebook.com/plugins/${plugin}.php?href=${encodeURIComponent(post.permalink)}&show_text=true`;
      return (
        <iframe
          title="Facebook post"
          src={src}
          className="aspect-video w-full bg-slate-100"
          allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share"
          allowFullScreen
        />
      );
    }
    if (post.platform === "tiktok" && post.embedUrl) {
      return (
        <iframe
          title={post.caption || "TikTok video"}
          src={post.embedUrl}
          className="aspect-video w-full bg-black"
          allow="encrypted-media; autoplay; clipboard-write; fullscreen; picture-in-picture; web-share"
          allowFullScreen
        />
      );
    }
    if (post.platform === "instagram" && activeMedia.mediaType === "video" && activeMedia.mediaUrl) {
      return mediaError ? (
        <MediaUnavailable onRefresh={refreshMedia} loading={mediaLoading} />
      ) : (
        <video
          key={activeMedia.mediaUrl}
          controls
          playsInline
          poster={activeMedia.thumbnailUrl || post.thumbnailUrl}
          src={activeMedia.mediaUrl}
          onError={() => setMediaError(true)}
          className="aspect-video w-full bg-black"
        />
      );
    }
    const imageUrl = activeMedia.mediaUrl || activeMedia.thumbnailUrl || post.thumbnailUrl;
    if (!imageUrl || mediaError) {
      return <MediaUnavailable onRefresh={refreshMedia} loading={mediaLoading} />;
    }
    return (
      <div className="relative grid aspect-video place-items-center bg-black">
        <Image
          src={imageUrl}
          alt={post.caption || "Post media"}
          width={1280}
          height={720}
          unoptimized
          onError={() => setMediaError(true)}
          className="max-h-full max-w-full object-contain"
        />
        {mediaItems.length > 1 && (
          <>
            <button
              type="button"
              onClick={() => setMediaIndex((current) => (current - 1 + mediaItems.length) % mediaItems.length)}
              aria-label="Previous carousel item"
              className="absolute left-2 rounded-full bg-black/60 p-2 text-white"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => setMediaIndex((current) => (current + 1) % mediaItems.length)}
              aria-label="Next carousel item"
              className="absolute right-2 rounded-full bg-black/60 p-2 text-white"
            >
              <ArrowRight className="h-5 w-5" />
            </button>
            <span className="absolute bottom-2 rounded-full bg-black/60 px-2 py-1 text-xs text-white">
              {mediaIndex + 1} / {mediaItems.length}
            </span>
          </>
        )}
      </div>
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Post details"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-stretch justify-center bg-black/60 md:items-center md:p-6"
    >
      <article className="flex h-[100dvh] w-full flex-col overflow-y-auto bg-[var(--surface)] text-[var(--foreground)] md:h-auto md:max-h-[90vh] md:max-w-4xl md:rounded-2xl md:border md:border-[var(--border)]">
        <header className="sticky top-0 z-10 flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface)] px-4 py-3">
          <div className="flex items-center gap-2">
            <PlatformIcon platform={post.platform} />
            <span className="font-semibold capitalize">{post.platform} post</span>
          </div>
          <button type="button" onClick={onClose} aria-label="Close post details" className="rounded-lg p-2 hover:bg-[var(--surface-muted)]">
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="grid min-h-0 flex-1 md:grid-cols-[minmax(0,1.1fr)_minmax(320px,0.9fr)]">
          <section className="border-b border-[var(--border)] md:border-b-0 md:border-r">
            {renderMedia()}
            <div className="space-y-2 p-4">
              <p className="whitespace-pre-wrap break-words text-sm">{post.caption || "No caption."}</p>
              <div className="flex items-center justify-between text-xs text-[var(--muted)]">
                <time>{formatTime(post.publishedAt)}</time>
                <a href={post.permalink} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold hover:underline">
                  Open original <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>
          </section>

          <section className="min-h-0 p-4">
            <div className="mb-3 flex items-center gap-2">
              <MessageCircle className="h-4 w-4" />
              <h2 className="font-semibold">Comments</h2>
              <span className="rounded-full bg-[var(--surface-muted)] px-2 py-0.5 text-xs">
                {comments.length}
              </span>
            </div>
            {actionError && (
              <p role="alert" className="mb-3 rounded-lg border border-rose-300 bg-rose-50 p-2 text-xs text-rose-800">
                {actionError}
              </p>
            )}
            {post.platform === "tiktok" ? (
              <div className="rounded-xl border border-dashed border-[var(--border)] px-4 py-8 text-center">
                <NoticeInfo noticeId="tiktok-comments-unavailable" />
              </div>
            ) : comments.length === 0 && loadingComments ? (
              <p role="status" className="rounded-xl border border-dashed border-[var(--border)] px-4 py-8 text-center text-sm text-[var(--muted)]">
                Loading comments...
              </p>
            ) : comments.length === 0 ? (
              <p className="rounded-xl border border-dashed border-[var(--border)] px-4 py-8 text-center text-sm text-[var(--muted)]">
                No comments found for this post.
              </p>
            ) : (
              <div className="divide-y divide-[var(--border)] md:max-h-[65vh] md:overflow-y-auto md:pr-1">
                {comments.map((message) => (
                  <article key={`${message.platform}:${message.id}`} className="py-1">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <Avatar name={message.senderName} src={message.senderPhoto} className="h-8 w-8 shrink-0 text-[10px]" />
                      <span className="min-w-0 flex-1 truncate text-sm font-semibold">{message.senderName}</span>
                      <PlatformIcon platform={message.platform} className="h-3.5 w-3.5 shrink-0" />
                      <span title="Comment" aria-label="Comment" className="inline-flex shrink-0 text-[var(--muted)]">
                        <MessageCircle className="h-3.5 w-3.5" />
                      </span>
                      <time className="shrink-0 text-[10px] text-[var(--muted)]">{formatTime(message.time)}</time>
                      <DropdownMenu
                        label="More comment actions"
                        closeKey={`${post.platform}:${post.id}`}
                        triggerClassName="h-7 w-7"
                      >
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => void updateState(message, message.isStarred ? "unstar" : "star")}
                          className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs hover:bg-[var(--surface-muted)]"
                        >
                          <Star className="h-3.5 w-3.5" fill={message.isStarred ? "currentColor" : "none"} />
                          {message.isStarred ? "Remove star" : "Star comment"}
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => void updateState(message, message.isDone ? "undone" : "done")}
                          className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs hover:bg-[var(--surface-muted)]"
                        >
                          <Archive className="h-3.5 w-3.5" />
                          {message.isDone ? "Move to inbox" : "Mark done"}
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(message.text);
                              setReplyStatus((current) => ({ ...current, [message.id]: "Text copied." }));
                            } catch {
                              setActionError("Could not copy text. Check browser clipboard permissions.");
                            }
                          }}
                          className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs hover:bg-[var(--surface-muted)]"
                        >
                          <Copy className="h-3.5 w-3.5" /> Copy text
                        </button>
                        {message.platform === "facebook" && (
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => void performAction(message, "like")}
                            className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs hover:bg-[var(--surface-muted)]"
                          >
                            <Heart className="h-3.5 w-3.5" /> Like comment
                          </button>
                        )}
                        {message.link && (
                          <a
                            role="menuitem"
                            href={message.link}
                            target="_blank"
                            rel="noreferrer"
                            className="flex items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs hover:bg-[var(--surface-muted)]"
                          >
                            <ExternalLink className="h-3.5 w-3.5" /> Open original comment
                          </a>
                        )}
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => void performAction(message, "hide")}
                          className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs hover:bg-[var(--surface-muted)]"
                        >
                          <EyeOff className="h-3.5 w-3.5" /> Hide comment
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => void performAction(message, "delete")}
                          className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs text-rose-700 hover:bg-rose-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Delete comment
                        </button>
                      </DropdownMenu>
                    </div>
                    <p className={`whitespace-pre-wrap break-words text-[13px] leading-4 ${expandedComments[message.id] ? "" : "line-clamp-2"}`}>
                      {message.text}
                    </p>
                    <div className="flex min-h-5 items-center gap-3 pt-0.5">
                      <button
                        type="button"
                        onClick={() => setReplyOpen((current) => ({ ...current, [message.id]: !current[message.id] }))}
                        className="text-[11px] font-semibold text-[var(--muted)] hover:text-[var(--foreground)]"
                      >
                        {replyOpen[message.id] ? "Close reply" : "Reply"}
                      </button>
                      <a
                        href={post.permalink}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[11px] font-semibold text-[var(--muted)] hover:text-[var(--foreground)]"
                      >
                        Open post
                      </a>
                      {message.text.length > 120 && (
                        <button
                          type="button"
                          onClick={() => setExpandedComments((current) => ({ ...current, [message.id]: !current[message.id] }))}
                          className="text-[11px] font-semibold text-[var(--muted)] hover:text-[var(--foreground)]"
                        >
                          {expandedComments[message.id] ? "less" : "more"}
                        </button>
                      )}
                    </div>
                    <div className="ml-10">
                        {(message.replies?.length ?? 0) > 0 && (
                          <div className="mt-3 space-y-3 border-l-2 border-[var(--border)] pl-3">
                            {message.replies?.map((reply) => (
                              <div key={reply.id} className="flex gap-2">
                                <Avatar name={reply.senderName} src={reply.senderPhoto} className="h-7 w-7 text-[10px]" />
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-2 text-xs font-semibold">
                                    {reply.senderName}
                                    {reply.isMe && <span className="text-[var(--muted)]">You</span>}
                                  </div>
                                  <p className="mt-1 whitespace-pre-wrap break-words text-sm">{reply.text}</p>
                                  <time className="mt-1 block text-[11px] text-[var(--muted)]">{formatTime(reply.time)}</time>
                                </div>
                              </div>
                            ))}
                            {hasMoreComments && (
                              <button
                                type="button"
                                onClick={onLoadMoreComments}
                                disabled={loadingMoreComments}
                                className="w-full rounded-lg border border-[var(--border)] px-3 py-2 text-sm font-semibold text-[var(--foreground)] disabled:opacity-50"
                              >
                                {loadingMoreComments ? "Loading..." : "Load more comments"}
                              </button>
                            )}
                          </div>
                        )}
                        {replyOpen[message.id] && (
                          <form
                            className="mt-3 space-y-2"
                            onSubmit={(event) => {
                              event.preventDefault();
                              void sendReply(message);
                            }}
                          >
                            {savedReplies.length > 0 && (
                              <select
                                aria-label="Insert a saved reply"
                                defaultValue=""
                                onChange={(event) => {
                                  const template = savedReplies.find((item) => item.id === event.target.value);
                                  if (template) setReplyText((current) => ({ ...current, [message.id]: template.text }));
                                  event.target.value = "";
                                }}
                                className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-2 text-xs"
                              >
                                <option value="">Insert saved reply...</option>
                                {savedReplies.map((reply) => <option key={reply.id} value={reply.id}>{reply.text}</option>)}
                              </select>
                            )}
                            <div className="flex gap-2">
                              <textarea
                                value={replyText[message.id] ?? ""}
                                onChange={(event) => setReplyText((current) => ({ ...current, [message.id]: event.target.value }))}
                                aria-label={`Reply to ${message.senderName}`}
                                placeholder={`Reply on ${message.platform}...`}
                                className="min-h-10 min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-2 text-sm"
                              />
                              <button type="submit" disabled={replying[message.id] || !replyText[message.id]?.trim()} className="self-end rounded-lg bg-slate-950 px-3 py-2 text-xs font-semibold text-white disabled:opacity-40">
                                {replying[message.id] ? "Sending..." : "Send"}
                              </button>
                            </div>
                          </form>
                        )}
                        {replyStatus[message.id] && (
                          <p role="status" className="mt-2 text-xs text-emerald-700">{replyStatus[message.id]}</p>
                        )}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      </article>
    </div>
  );
}

function MediaUnavailable({ onRefresh, loading }: { onRefresh: () => void; loading: boolean }) {
  return (
    <div className="grid aspect-video place-items-center bg-slate-100 p-4 text-center">
      <div>
        <p className="text-sm text-slate-600">This media link may have expired.</p>
        <button type="button" onClick={onRefresh} disabled={loading} className="mt-2 rounded-lg bg-slate-950 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
          {loading ? "Refreshing..." : "Reload media"}
        </button>
      </div>
    </div>
  );
}
