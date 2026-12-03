"use client";

import { useEffect, useRef } from "react";
import { Archive, ArrowLeft, Send, Star } from "lucide-react";
import Avatar from "@/components/avatar";
import PlatformIcon from "@/components/platform-icon";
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
  const visibleMessages = conversation.messages.slice(-visibleCount);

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
    <section className="fixed inset-0 z-50 flex h-[100dvh] min-w-0 flex-col bg-white pt-[env(safe-area-inset-top)] md:static md:z-auto md:h-[min(75vh,800px)] md:min-h-[560px] md:overflow-hidden md:rounded-xl md:border md:border-slate-200 md:py-0 md:shadow-sm">
      <header className="flex items-center gap-3 border-b border-slate-200 px-3 py-3">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to inbox"
          className="rounded-lg p-2 text-slate-600 hover:bg-slate-100"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <Avatar name={conversation.senderName} src={conversation.senderPhoto} className="h-10 w-10 text-sm" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h2 className="truncate text-sm font-semibold text-slate-900">{conversation.senderName}</h2>
            <PlatformIcon platform={conversation.platform} />
          </div>
          <p className="text-xs text-slate-500">
            {conversation.messages.length} {conversation.messages.length === 1 ? "message" : "messages"}
          </p>
        </div>
        <button
          type="button"
          onClick={onToggleStar}
          aria-label={conversation.isStarred ? "Remove star from conversation" : "Star conversation"}
          title={conversation.isStarred ? "Remove star" : "Star"}
          className={`rounded-lg p-2 ${conversation.isStarred ? "text-amber-500" : "text-slate-400 hover:text-amber-500"}`}
        >
          <Star className="h-5 w-5" fill={conversation.isStarred ? "currentColor" : "none"} />
        </button>
        <button
          type="button"
          onClick={onToggleDone}
          aria-label={conversation.isDone ? "Move conversation to inbox" : "Mark conversation done"}
          title={conversation.isDone ? "Move to inbox" : "Mark done"}
          className="rounded-lg p-2 text-slate-400 hover:text-slate-700"
        >
          <Archive className="h-5 w-5" />
        </button>
      </header>

      <div ref={messagesContainer} className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-slate-50 px-3 py-4">
        {(hasOlder || conversation.messages.length > visibleMessages.length) && (
          <div className="text-center">
            <button type="button" onClick={loadOlder} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600">
              Load older messages
            </button>
          </div>
        )}
        {visibleMessages.map((message, index) => {
          const dateLabel = messageDateLabel(message.time);
          const previousMessage = visibleMessages[index - 1];
          const showDate =
            index === 0 || messageDateLabel(previousMessage?.time ?? "") !== dateLabel;
          const isMe = message.senderName === "You";
          return (
            <div key={`${message.platform}-${message.id}`}>
              {showDate && (
                <div className="my-3 flex justify-center">
                  <span className="rounded-full bg-white px-3 py-1 text-[11px] text-slate-500 shadow-sm">
                    {dateLabel}
                  </span>
                </div>
              )}
              <div className={`flex items-end gap-2 ${isMe ? "justify-end" : "justify-start"}`}>
                {!isMe && (
                  <Avatar name={message.senderName} src={message.senderPhoto} className="h-7 w-7 text-[10px]" />
                )}
                <div
                  className={`max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-sm ${
                    isMe
                      ? "rounded-br-sm bg-blue-600 text-white"
                      : "rounded-bl-sm border border-slate-200 bg-white text-slate-800"
                  }`}
                >
                  <p>{message.text}</p>
                  <time className={`mt-1 block text-right text-[10px] ${isMe ? "text-blue-100" : "text-slate-400"}`}>
                    {message.time && !Number.isNaN(Date.parse(message.time))
                      ? new Date(message.time).toLocaleTimeString([], {
                          hour: "numeric",
                          minute: "2-digit",
                        })
                      : ""}
                  </time>
                </div>
                {isMe && (
                  <Avatar name="You" className="h-7 w-7 text-[10px]" />
                )}
              </div>
            </div>
          );
        })}
      </div>

      {stateError && (
        <p role="alert" className="border-t border-slate-100 px-3 pt-2 text-xs text-rose-700">
          {stateError}
        </p>
      )}
      {replyStatus && (
        <p
          role={replyStatus === "Reply sent." ? "status" : "alert"}
          className={`border-t border-slate-100 px-3 pt-2 text-xs ${
            replyStatus === "Reply sent." ? "text-emerald-700" : "text-rose-700"
          }`}
        >
          {replyStatus}
        </p>
      )}
      <form
        className="shrink-0 space-y-2 border-t border-slate-200 bg-white p-3 pb-[calc(env(safe-area-inset-bottom)+12px)] md:pb-3"
        onSubmit={(event) => {
          event.preventDefault();
          onSend();
        }}
      >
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
        <div className="flex gap-2">
          <input
            value={replyText}
            onChange={(event) => onReplyTextChange(event.target.value)}
            placeholder={`Message ${conversation.senderName}...`}
            aria-label={`Reply to ${conversation.senderName}`}
            className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-slate-400"
          />
          <button
            type="submit"
            disabled={isSending || !replyText.trim()}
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
