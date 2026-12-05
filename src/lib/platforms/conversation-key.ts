import type { InboxMessage } from "@/lib/platforms/types";

export function getConversationKey(message: InboxMessage) {
  const target = message.replyTarget?.id ?? "";
  const recipientId = target.includes("|") ? target.slice(target.indexOf("|") + 1) : target;
  const identity = message.platform === "gmail"
    ? `${message.replyTarget?.kind === "gmail-dm" ? message.replyTarget.accountId : ""}:${target}`
    : recipientId || message.link || message.senderName.toLocaleLowerCase();
  return `${message.platform}:${identity}`;
}

export function getNotificationConversationId(message: InboxMessage) {
  return message.type === "comment" ? message.id : getConversationKey(message);
}
