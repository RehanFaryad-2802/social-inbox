"use client";

import { Archive, Star } from "lucide-react";
import Avatar from "@/components/avatar";
import PlatformIcon from "@/components/platform-icon";
import type { DmConversation } from "@/components/conversation-chat";

export default function ConversationRow({
  conversation,
  onOpen,
  onToggleStar,
  onToggleDone,
}: {
  conversation: DmConversation;
  onOpen: () => void;
  onToggleStar: () => void;
  onToggleDone: () => void;
}) {
  const preview = conversation.latestMessage.subject
    ? `${conversation.latestMessage.subject} · ${conversation.latestMessage.snippet || conversation.latestMessage.text}`
    : conversation.latestMessage.senderName === "You"
      ? `You: ${conversation.latestMessage.text}`
      : conversation.latestMessage.text;

  return (
    <article className={`flex items-center gap-2 rounded-xl border bg-white p-2.5 shadow-sm ${conversation.unreadCount ? "border-slate-300" : "border-slate-200"}`}>
      <button
        type="button"
        onClick={onOpen}
        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
      >
        {conversation.unreadCount > 0 && (
          <span className="h-2 w-2 shrink-0 rounded-full bg-blue-600" aria-label={`${conversation.unreadCount} unread messages`} />
        )}
        <Avatar name={conversation.senderName} src={conversation.senderPhoto} className="h-10 w-10 text-sm" />
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate text-sm font-semibold text-slate-900">{conversation.senderName}</span>
            <PlatformIcon platform={conversation.platform} />
          </span>
          <span className="mt-0.5 block truncate text-sm text-slate-600">{preview}</span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          <time className="text-[11px] text-slate-400">
            {conversation.latestMessage.time
              ? new Date(conversation.latestMessage.time).toLocaleString()
              : ""}
          </time>
          {conversation.unreadCount > 0 && (
            <span className="rounded-full bg-blue-600 px-2 py-0.5 text-[10px] font-bold text-white">
              {conversation.unreadCount}
            </span>
          )}
        </span>
      </button>
      <div className="flex shrink-0 items-center">
        <button
          type="button"
          onClick={onToggleStar}
          aria-label={conversation.isStarred ? "Remove star from conversation" : "Star conversation"}
          title={conversation.isStarred ? "Remove star" : "Star"}
          className={`rounded p-1 ${conversation.isStarred ? "text-amber-500" : "text-slate-400 hover:text-amber-500"}`}
        >
          <Star className="h-4 w-4" fill={conversation.isStarred ? "currentColor" : "none"} />
        </button>
        <button
          type="button"
          onClick={onToggleDone}
          aria-label={conversation.isDone ? "Move conversation to inbox" : "Mark conversation done"}
          title={conversation.isDone ? "Move to inbox" : "Mark done"}
          className="rounded p-1 text-slate-400 hover:text-slate-700"
        >
          <Archive className="h-4 w-4" />
        </button>
      </div>
    </article>
  );
}
