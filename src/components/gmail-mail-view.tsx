"use client";

import { useEffect, useState } from "react";
import {
  Archive,
  ArrowLeft,
  ChevronDown,
  ExternalLink,
  Mail,
  Reply,
  Send,
  Star,
} from "lucide-react";
import Avatar from "@/components/avatar";
import ErrorDetails from "@/components/error-details";
import PlatformIcon from "@/components/platform-icon";
import AiReplySuggestions from "@/components/ai-reply-suggestions";
import type { DmConversation } from "@/components/conversation-chat";

function rowDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const today = new Date();
  return date.toDateString() === today.toDateString()
    ? date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function messageDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Unknown date"
    : date.toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
      });
}

export function GmailThreadRow({
  conversation,
  isUnreadOverride = false,
  isSelected = false,
  onOpen,
  onToggleStar,
  onToggleDone,
}: {
  conversation: DmConversation;
  isUnreadOverride?: boolean;
  isSelected?: boolean;
  onOpen: () => void;
  onToggleStar: () => void;
  onToggleDone: () => void;
}) {
  const latest = conversation.latestMessage;
  const unread = conversation.unreadCount > 0 || isUnreadOverride;
  const snippet = latest.snippet || latest.text;

  return (
    <article
      className={`relative flex items-center gap-1 border-b border-slate-200 px-2 py-2 ${
        isSelected
          ? "bg-[var(--inbox-selected-background)]"
          : unread
            ? "bg-white"
            : "bg-slate-100"
      }`}
    >
      {isSelected && (
        <span
          aria-hidden="true"
          className="absolute inset-y-0 left-0 w-[3px] bg-[var(--inbox-selected-accent)]"
        />
      )}
      <button
        type="button"
        onClick={onOpen}
        className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 text-left"
      >
        <span className={`truncate text-sm ${unread ? "font-bold text-slate-900" : "font-medium text-slate-700"}`}>
          {conversation.senderName}
        </span>
        <time className={`text-right text-xs ${unread ? "font-semibold text-slate-700" : "text-slate-500"}`}>
          {rowDate(latest.time)}
        </time>
        <span className="flex min-w-0 items-center gap-1.5">
          <PlatformIcon platform="gmail" className="h-3.5 w-3.5 shrink-0" />
          <span className={`truncate text-sm font-semibold ${unread ? "text-slate-900" : "text-slate-700"}`}>
            {latest.subject || "(No subject)"}
            <span className="font-normal text-slate-500"> — {snippet}</span>
          </span>
        </span>
        <span className="sr-only">
          {unread ? `${conversation.unreadCount} unread messages` : "Read"}
        </span>
      </button>
      <div className="flex shrink-0 items-center">
        <button
          type="button"
          onClick={onToggleStar}
          aria-label={conversation.isStarred ? "Remove star from thread" : "Star thread"}
          title={conversation.isStarred ? "Remove star" : "Star"}
          className={`rounded p-1.5 ${
            conversation.isStarred ? "text-amber-500" : "text-[var(--muted)] hover:bg-[var(--surface-muted)] hover:text-amber-500"
          }`}
        >
          <Star className="h-4 w-4" fill={conversation.isStarred ? "currentColor" : "none"} />
        </button>
        <button
          type="button"
          onClick={onToggleDone}
          aria-label={conversation.isDone ? "Move thread to inbox" : "Archive thread"}
          title={conversation.isDone ? "Move to inbox" : "Archive"}
          className="rounded p-1.5 text-[var(--muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--foreground)]"
        >
          <Archive className="h-4 w-4" />
        </button>
      </div>
    </article>
  );
}

export function GmailThreadView({
  conversation,
  replyText,
  isSending,
  replyStatus,
  stateError,
  onBack,
  onReplyTextChange,
  onSend,
  onToggleStar,
  onToggleDone,
  onMarkUnread,
}: {
  conversation: DmConversation;
  replyText: string;
  isSending: boolean;
  replyStatus: string;
  stateError: string;
  onBack: () => void;
  onReplyTextChange: (text: string) => void;
  onSend: () => void;
  onToggleStar: () => void;
  onToggleDone: () => void;
  onMarkUnread: () => void;
}) {
  const [expandedMessages, setExpandedMessages] = useState<Record<string, boolean>>({});
  const [composerOpen, setComposerOpen] = useState(false);
  const latest = conversation.latestMessage;
  const replies = latest.replies ?? [];
  const latestReplyId = replies[replies.length - 1]?.id;
  const aiMessages = replies.length > 0
    ? replies.map((message) => ({
        role: message.isMe ? "me" as const : "them" as const,
        text: message.text,
        time: message.time,
      }))
    : [{
        role: latest.senderName === "You" ? "me" as const : "them" as const,
        text: latest.text,
        time: latest.time,
      }];
  const subject = latest.subject || "(No subject)";
  const replySubject = /^re:/i.test(subject) ? subject : `Re: ${subject}`;
  const recipient =
    latest.replyToAddress ||
    [...replies].reverse().find((message) => !message.isMe)?.senderEmail ||
    latest.senderEmail ||
    "";

  return (
    <section className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-slate-50 shadow-sm">
      <header className="shrink-0 border-b border-slate-200 bg-white px-3 py-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to inbox"
            className="rounded-lg p-2 text-[var(--muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--foreground)]"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <h2 className="min-w-0 flex-1 truncate text-lg font-semibold text-slate-900 sm:text-xl">
            {subject}
          </h2>
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-red-50 px-2 py-1 text-xs font-semibold text-red-700">
            <PlatformIcon platform="gmail" className="h-3.5 w-3.5" />
            Gmail
          </span>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-1 pl-1 sm:pl-11">
          <button
            type="button"
            onClick={onToggleDone}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-xs font-semibold text-[var(--foreground)] hover:bg-[var(--surface-muted)]"
          >
            <Archive className="h-4 w-4" />
            {conversation.isDone ? "Move to inbox" : "Archive (Done)"}
          </button>
          <button
            type="button"
            onClick={onToggleStar}
            aria-label={conversation.isStarred ? "Remove star" : "Star"}
            className={`rounded-lg border border-[var(--border)] p-1.5 ${
              conversation.isStarred ? "text-amber-500" : "text-[var(--muted)] hover:bg-[var(--surface-muted)] hover:text-amber-500"
            }`}
          >
            <Star className="h-4 w-4" fill={conversation.isStarred ? "currentColor" : "none"} />
          </button>
          <button
            type="button"
            onClick={onMarkUnread}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-xs font-semibold text-[var(--foreground)] hover:bg-[var(--surface-muted)]"
          >
            <Mail className="h-4 w-4" />
            Mark as unread
          </button>
          {latest.link && (
            <a
              href={latest.link}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-xs font-semibold text-[var(--foreground)] hover:bg-[var(--surface-muted)]"
            >
              Open in Gmail
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>
      </header>

      <div className="min-h-0 flex-1 space-y-2 overflow-x-hidden overflow-y-auto overscroll-contain px-3 py-3 sm:px-5">
        {replies.map((message) => {
          const expanded = expandedMessages[message.id] ?? message.id === latestReplyId;
          const senderName = message.isMe ? "You" : message.senderName;
          const preview = (message.snippet || message.text).replace(/\s+/g, " ").trim();

          return (
            <article key={message.id} className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() =>
                  setExpandedMessages((current) => ({
                    ...current,
                    [message.id]: !expanded,
                  }))
                }
                className={`flex w-full min-w-0 items-center gap-2 text-left ${
                  expanded ? "px-3 py-3 sm:px-4" : "px-3 py-2"
                }`}
              >
                <Avatar
                  name={senderName}
                  src={message.senderPhoto}
                  className={expanded ? "h-9 w-9 shrink-0 text-xs" : "h-7 w-7 shrink-0 text-[9px]"}
                />
                <span className="min-w-0 flex-1">
                  <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
                    <span className="truncate text-sm font-semibold text-slate-900">{senderName}</span>
                    {expanded && message.senderEmail && (
                      <span className="truncate text-xs text-slate-500">&lt;{message.senderEmail}&gt;</span>
                    )}
                    {!expanded && (
                      <span className="min-w-0 flex-1 truncate text-xs text-slate-500">
                        — {preview}
                      </span>
                    )}
                  </span>
                  {expanded && <span className="mt-0.5 block text-xs text-slate-500">to me</span>}
                </span>
                <time className="shrink-0 text-[11px] text-slate-500">{messageDate(message.time)}</time>
                <ChevronDown
                  className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${
                    expanded ? "rotate-180" : ""
                  }`}
                />
              </button>
              {expanded && (
                <div className="border-t border-slate-100 px-4 py-3 sm:pl-16">
                  <SanitizedEmailBody htmlBody={message.htmlBody} text={message.text} />
                </div>
              )}
            </article>
          );
        })}
        {replies.length === 0 && (
          <article className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-600">
            {latest.text}
          </article>
        )}
      </div>

      {(stateError || replyStatus) && (
        <div className="shrink-0 space-y-1 border-t border-slate-200 bg-white px-4 pt-2">
          {stateError && (
            <div role="alert" className="status-banner status-banner-error rounded-lg px-2 py-1 text-xs">
              <p>Could not update inbox status. Please try again.</p>
              <ErrorDetails message={stateError} />
            </div>
          )}
          {replyStatus && (
            ["Reply sent.", "Text copied.", "Comment liked."].includes(replyStatus) ? (
              <p role="status" className="text-xs text-emerald-700">{replyStatus}</p>
            ) : (
              <div role="alert" className="status-banner status-banner-error rounded-lg px-2 py-1 text-xs">
                <p>Could not send the reply. Please try again.</p>
                <ErrorDetails message={replyStatus} />
              </div>
            )
          )}
        </div>
      )}
      <footer className="shrink-0 border-t border-slate-200 bg-white p-3">
        {!composerOpen ? (
          <button
            type="button"
            onClick={() => setComposerOpen(true)}
            className="inline-flex items-center gap-2 rounded-full border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Reply className="h-4 w-4" />
            Reply
          </button>
        ) : (
          <form
            className="space-y-2"
            onSubmit={(event) => {
              event.preventDefault();
              onSend();
            }}
          >
            <label className="flex items-center gap-2 text-xs text-slate-500">
              <span className="w-12 shrink-0">To</span>
              <input
                readOnly
                value={recipient}
                className="min-w-0 flex-1 border-0 bg-transparent py-1 text-sm text-slate-700 outline-none"
                aria-label="Reply recipient"
              />
            </label>
            <label className="flex items-center gap-2 border-b border-slate-100 pb-2 text-xs text-slate-500">
              <span className="w-12 shrink-0">Subject</span>
              <input
                readOnly
                value={replySubject}
                className="min-w-0 flex-1 border-0 bg-transparent py-1 text-sm text-slate-700 outline-none"
                aria-label="Reply subject"
              />
            </label>
            <AiReplySuggestions
              platform="gmail"
              kind="mail"
              threadId={conversation.key}
              lastMessageId={latestReplyId || latest.id}
              messages={aiMessages}
              value={replyText}
              className="relative w-full"
              onApply={onReplyTextChange}
            >
              <textarea
                autoFocus
                value={replyText}
                disabled={isSending}
                onChange={(event) => onReplyTextChange(event.target.value)}
                placeholder="Write your reply..."
                aria-label="Reply to this Gmail thread"
                rows={1}
                style={{ minHeight: "calc(1.4em + 12px)", maxHeight: "calc(6 * 1.4em + 12px)" }}
                className="min-h-0 min-w-0 flex-1 resize-none border-0 bg-transparent px-0 py-1.5 text-sm leading-[1.4] text-[var(--foreground)] outline-none placeholder:text-[var(--muted)] disabled:opacity-60"
              />
            </AiReplySuggestions>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setComposerOpen(false)}
                className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSending || !replyText.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Send className="h-4 w-4" />
                {isSending ? "Sending..." : "Send"}
              </button>
            </div>
          </form>
        )}
      </footer>
    </section>
  );
}

function SanitizedEmailBody({ htmlBody, text }: { htmlBody?: string; text: string }) {
  const [result, setResult] = useState<{ source: string; html: string } | null>(null);
  const safeHtml = htmlBody && result?.source === htmlBody ? result.html : null;

  useEffect(() => {
    if (!htmlBody) return;
    const source = htmlBody;
    let active = true;

    async function sanitize() {
      try {
        const { default: DOMPurify } = await import("dompurify");
        const clean = DOMPurify.sanitize(source, {
          USE_PROFILES: { html: true },
          FORBID_TAGS: ["script", "iframe", "object", "embed", "form", "base", "meta"],
        });
        const template = document.createElement("template");
        template.innerHTML = clean;
        template.content.querySelectorAll("a").forEach((link) => {
          link.setAttribute("target", "_blank");
          link.setAttribute("rel", "noopener noreferrer");
        });
        if (active) setResult({ source, html: template.innerHTML });
      } catch (error) {
        console.error("Could not sanitize a Gmail message body:", error);
        if (active) setResult(null);
      }
    }

    void sanitize();
    return () => {
      active = false;
    };
  }, [htmlBody]);

  if (safeHtml !== null) {
    return (
      <div
        className="gmail-email-body max-w-full overflow-x-auto break-words text-sm text-slate-800 [&_a]:text-blue-700 [&_a]:underline [&_img]:h-auto [&_img]:max-w-full [&_pre]:h-auto [&_pre]:max-w-full [&_pre]:whitespace-pre-wrap [&_table]:h-auto [&_table]:max-w-full"
        dangerouslySetInnerHTML={{ __html: safeHtml }}
      />
    );
  }

  return <p className="whitespace-pre-wrap break-words text-sm text-slate-800">{text}</p>;
}
