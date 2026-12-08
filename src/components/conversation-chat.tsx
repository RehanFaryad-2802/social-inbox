"use client";

import { useEffect, useRef } from "react";
import { Archive, ArrowLeft, Send, Star } from "lucide-react";
import Avatar from "@/components/avatar";
import ErrorDetails from "@/components/error-details";
import NoticeInfo from "@/components/notice-info";
import PlatformIcon from "@/components/platform-icon";
import AiReplySuggestions from "@/components/ai-reply-suggestions";
import type { InboxMessage, PlatformName } from "@/lib/platforms/types";

export type DmConversation = {
  key: string;
  platform: PlatformName;
  messages: InboxMessage[];
  latestMessage: InboxMessage;
  senderName: string;
  senderPhoto: string;
  unreadCount: number;
  isStarred: boolean;
  isDone: boolean;
  isReplied: boolean;
};

type SavedReply = { id: string; text: string };

type ConversationChatProps = {
  conversation: DmConversation;
  savedReplies: SavedReply[];
  replyText: string;
  isSending: boolean;
  replyStatus: string;
  stateError: string;
  currentTime: number;
  visibleCount: number;
  hasOlder: boolean;
  onLoadOlder: () => void;
  onBack: () => void;
  onReplyTextChange: (text: string) => void;
  onSend: () => void;
  onToggleStar: () => void;
  onToggleDone: () => void;
};

function messageDateLabel(time: string) {
  const date = new Date(time);
  return Number.isNaN(date.getTime())
    ? "Unknown date"
    : date.toLocaleDateString(undefined, {
        weekday: "long",
        month: "long",
        day: "numeric",
        year: "numeric",
      });
}

export default function ConversationChat({
  conversation,
  savedReplies,
  replyText,
  isSending,
  replyStatus,
  stateError,
  currentTime,
  visibleCount,
  hasOlder,
  onLoadOlder,
  onBack,
  onReplyTextChange,
  onSend,
  onToggleStar,
  onToggleDone,
}: ConversationChatProps) {
  const messagesContainer = useRef<HTMLDivElement>(null);
  const pendingScrollAdjustment = useRef<{ height: number; top: number } | null>(null);
  const chatMessages = conversation.platform === "gmail"
    ? conversation.messages.flatMap((message) =>
        message.replies?.length
          ? message.replies.map((reply) => ({
              ...message,
              id: reply.id,
              senderName: reply.isMe ? "You" : reply.senderName,
              senderPhoto: reply.senderPhoto,
              text: reply.text,
              time: reply.time,
              replies: undefined,
            }))
          : [message],
      )
    : conversation.messages;
  const visibleMessages = conversation.platform === "gmail"
    ? chatMessages
    : chatMessages.slice(-visibleCount);
  const dateGroups = visibleMessages.reduce<Array<{
    label: string;
    items: Array<{ message: InboxMessage; index: number }>;
  }>>((groups, message, index) => {
    const label = messageDateLabel(message.time);
    const currentGroup = groups[groups.length - 1];
    if (currentGroup?.label === label) {
      currentGroup.items.push({ message, index });
    } else {
      groups.push({ label, items: [{ message, index }] });
    }
    return groups;
  }, []);
  const isMetaConversation =
    conversation.platform === "facebook" || conversation.platform === "instagram";
  const lastIncomingMessage = [...conversation.messages]
    .reverse()
    .find((message) => message.senderName !== "You");
  const lastIncomingTime = lastIncomingMessage ? Date.parse(lastIncomingMessage.time) : Number.NaN;
  const replyWindowRemaining = Number.isFinite(lastIncomingTime)
    ? lastIncomingTime + 24 * 60 * 60 * 1000 - currentTime
    : 0;
  const minutesRemaining = Math.ceil(replyWindowRemaining / 60_000);
  const replyWindowOpen = !isMetaConversation || (currentTime > 0 && replyWindowRemaining > 0);
  const replyWindowHint = isMetaConversation && currentTime > 0 && replyWindowOpen
    ? `Reply window closes in ${Math.floor(minutesRemaining / 60)}h ${minutesRemaining % 60}m`
    : null;
  const replyWindowNotice = conversation.platform === "instagram"
    ? "instagram-reply-window"
    : "messenger-reply-window";

  useEffect(() => {
    const container = messagesContainer.current;
    if (container) container.scrollTop = container.scrollHeight;
  }, [conversation.key]);

  useEffect(() => {
    const container = messagesContainer.current;
    const previous = pendingScrollAdjustment.current;
    if (!container || !previous) return;
    container.scrollTop = previous.top + container.scrollHeight - previous.height;
    pendingScrollAdjustment.current = null;
  }, [conversation.messages.length]);

  function loadOlder() {
    const container = messagesContainer.current;
    if (container) {
      pendingScrollAdjustment.current = {
        height: container.scrollHeight,
        top: container.scrollTop,
      };
    }
    onLoadOlder();
  }

  return (
    <section className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <header className="flex shrink-0 items-center gap-3 border-b border-slate-200 px-3 py-3">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to inbox"
          className="rounded-lg p-2 text-[var(--muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--foreground)]"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <Avatar name={conversation.senderName} src={conversation.senderPhoto} className="h-10 w-10 text-sm" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h2 className="truncate text-sm font-semibold text-slate-900">{conversation.senderName}</h2>
            <PlatformIcon platform={conversation.platform} />
          </div>
          {conversation.latestMessage.subject && (
            <p className="truncate text-xs text-slate-500">
              {conversation.latestMessage.subject}
            </p>
          )}
          <p className="text-xs text-slate-500">
            {conversation.platform === "gmail"
              ? `${visibleMessages.length} ${visibleMessages.length === 1 ? "message" : "messages"}`
              : `${conversation.messages.length} ${conversation.messages.length === 1 ? "message" : "messages"}`}
          </p>
        </div>
        <button
          type="button"
          onClick={onToggleStar}
          aria-label={conversation.isStarred ? "Remove star from conversation" : "Star conversation"}
          title={conversation.isStarred ? "Remove star" : "Star"}
          className={`rounded-lg p-2 ${conversation.isStarred ? "text-amber-500" : "text-[var(--muted)] hover:bg-[var(--surface-muted)] hover:text-amber-500"}`}
        >
          <Star className="h-5 w-5" fill={conversation.isStarred ? "currentColor" : "none"} />
        </button>
        <button
          type="button"
          onClick={onToggleDone}
          aria-label={conversation.isDone ? "Move conversation to inbox" : "Mark conversation done"}
          title={conversation.isDone ? "Move to inbox" : "Mark done"}
          className="rounded-lg p-2 text-[var(--muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--foreground)]"
        >
          <Archive className="h-5 w-5" />
        </button>
      </header>

      <div ref={messagesContainer} className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-slate-50 px-3 py-1.5">
        {(hasOlder || conversation.messages.length > visibleMessages.length) && (
          <div className="pb-2 text-center">
            <button type="button" onClick={loadOlder} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600">
              Load older messages
            </button>
          </div>
        )}
        {dateGroups.map((group) => (
          <div key={`${group.label}-${group.items[0]?.message.id}`} className="pb-2">
            <div className="sticky top-0 z-10 flex justify-center py-0.5">
              <span className="rounded-full bg-white/90 px-2.5 py-0.5 text-[10px] text-slate-500 shadow-sm backdrop-blur">
                {group.label}
              </span>
            </div>
            {group.items.map(({ message, index }) => {
              const previousMessage = visibleMessages[index - 1];
              const nextMessage = visibleMessages[index + 1];
              const isMe = message.senderName === "You";
              const previousIsSameSender =
                previousMessage?.senderName === message.senderName &&
                messageDateLabel(previousMessage.time) === group.label;
              const nextIsSameSender =
                nextMessage?.senderName === message.senderName &&
                messageDateLabel(nextMessage.time) === group.label;
              const showAvatar = !previousIsSameSender;
              const time = message.time && !Number.isNaN(Date.parse(message.time))
                ? new Date(message.time).toLocaleTimeString([], {
                    hour: "numeric",
                    minute: "2-digit",
                  })
                : "";
          return (
            <div
              key={`${message.platform}-${message.id}`}
              className={previousIsSameSender ? "mt-0.5" : "mt-1"}
            >
              <div className={`flex items-end gap-1.5 ${isMe ? "justify-end" : "justify-start"}`}>
                {!isMe && (
                  showAvatar
                    ? <Avatar name={message.senderName} src={message.senderPhoto} className="h-6 w-6 shrink-0 text-[9px]" />
                    : <span className="h-6 w-6 shrink-0" aria-hidden="true" />
                )}
                <div
                  className={`max-w-[85%] rounded-2xl px-2.5 py-1.5 text-sm ${
                    isMe
                      ? `bg-blue-600 text-white ${previousIsSameSender ? "rounded-tr-md" : ""} ${nextIsSameSender ? "rounded-br-lg" : "rounded-br-sm"}`
                      : `border border-slate-200 bg-white text-slate-800 ${previousIsSameSender ? "rounded-tl-md" : ""} ${nextIsSameSender ? "rounded-bl-lg" : "rounded-bl-sm"}`
                  }`}
                >
                  <p className="whitespace-pre-wrap break-words">
                    {message.text}
                    {time && (
                      <time className={`ml-2 inline-block align-baseline text-[9px] leading-none ${isMe ? "text-blue-100" : "text-slate-400"}`}>
                        {time}
                      </time>
                    )}
                  </p>
                </div>
                {isMe && showAvatar && (
                  <Avatar name="You" className="h-6 w-6 shrink-0 text-[9px]" />
                )}
              </div>
            </div>
          );
            })}
          </div>
        ))}
      </div>

      {stateError && (
        <div role="alert" className="status-banner status-banner-error mx-3 mt-2 rounded-lg px-2 py-1 text-xs">
          <p>Could not update inbox status. Please try again.</p>
          <ErrorDetails message={stateError} />
        </div>
      )}
      {replyStatus && (
        ["Reply sent.", "Text copied.", "Comment liked."].includes(replyStatus) ? (
          <p role="status" className="px-3 pt-2 text-xs text-emerald-700">{replyStatus}</p>
        ) : (
          <div role="alert" className="status-banner status-banner-error mx-3 mt-2 rounded-lg px-2 py-1 text-xs">
            <p>Could not send the reply. Please try again.</p>
            <ErrorDetails message={replyStatus} />
          </div>
        )
      )}
      <form
        className="shrink-0 space-y-1.5 border-t border-slate-200 bg-white p-3"
        onSubmit={(event) => {
          event.preventDefault();
          onSend();
        }}
      >
        {!replyWindowOpen && (
          <div role="status" className="text-xs text-slate-500">
            <NoticeInfo noticeId={replyWindowNotice} />
          </div>
        )}
        {replyWindowHint && (
          <div className="text-[11px] text-slate-500">
            <NoticeInfo
              noticeId={conversation.platform === "instagram"
                ? "instagram-reply-window-open"
                : "facebook-reply-window-open"}
              message={`${replyWindowHint}.`}
            />
          </div>
        )}
        {savedReplies.length > 0 && (
          <select
            aria-label="Choose a saved reply"
            defaultValue=""
            onChange={(event) => {
              const template = savedReplies.find((reply) => reply.id === event.target.value);
              if (template) onReplyTextChange(template.text);
              event.target.value = "";
            }}
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
          >
            <option value="">Insert saved reply...</option>
            {savedReplies.map((reply) => (
              <option key={reply.id} value={reply.id}>{reply.text}</option>
            ))}
          </select>
        )}
        <div className="flex flex-wrap items-start gap-2">
          <AiReplySuggestions
            platform={conversation.platform}
            kind="dm"
            threadId={conversation.key}
            lastMessageId={chatMessages[chatMessages.length - 1]?.id ?? conversation.latestMessage.id}
            messages={chatMessages.map((message) => ({
              role: message.senderName === "You" ? "me" : "them",
              text: message.text,
              time: message.time,
            }))}
            value={replyText}
            blocked={!replyWindowOpen}
            onApply={onReplyTextChange}
          >
            <textarea
              value={replyText}
              rows={1}
              disabled={!replyWindowOpen || isSending}
              onChange={(event) => onReplyTextChange(event.target.value)}
              placeholder={`Message ${conversation.senderName}...`}
              aria-label={`Reply to ${conversation.senderName}`}
              style={{ minHeight: "calc(1.4em + 12px)", maxHeight: "calc(6 * 1.4em + 12px)" }}
              className="min-h-0 min-w-0 flex-1 resize-none border-0 bg-transparent px-0 py-1.5 text-sm leading-[1.4] text-[var(--foreground)] outline-none placeholder:text-[var(--muted)] disabled:cursor-not-allowed disabled:opacity-60"
            />
          </AiReplySuggestions>
          <button
            type="submit"
            disabled={isSending || !replyWindowOpen || !replyText.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-950 px-3 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Send className="h-4 w-4" />
            Send
          </button>
        </div>
      </form>
    </section>
  );
}
