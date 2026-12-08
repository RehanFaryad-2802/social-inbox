import type { PlatformName } from "@/lib/platforms/types";
import { geminiAiConsentText } from "@/lib/ai-consent";

export type NoticeCategory = "Limits" | "Connection" | "Storage" | "Data";
export type NoticePlatform = PlatformName | "General";

type NoticeDefinition = {
  id: string;
  platform: NoticePlatform;
  category: NoticeCategory;
  title: string;
  message: string;
};

export const notices = [
  {
    id: "tiktok-comments-unavailable",
    platform: "tiktok",
    category: "Limits",
    title: "TikTok comments",
    message: "Comments not available for TikTok.",
  },
  {
    id: "messenger-reply-window",
    platform: "facebook",
    category: "Limits",
    title: "Messenger reply window",
    message: "You can't reply here: Messenger only allows replies within 24 hours of their last message. It reopens when they message you again.",
  },
  {
    id: "instagram-reply-window",
    platform: "instagram",
    category: "Limits",
    title: "Instagram reply window",
    message: "You can't reply here: Instagram only allows replies within 24 hours of their last message. It reopens when they message you again.",
  },
  {
    id: "facebook-reply-window-open",
    platform: "facebook",
    category: "Limits",
    title: "Messenger reply window",
    message: "Reply window closes in <time remaining>.",
  },
  {
    id: "instagram-reply-window-open",
    platform: "instagram",
    category: "Limits",
    title: "Instagram reply window",
    message: "Reply window closes in <time remaining>.",
  },
  {
    id: "facebook-not-connected",
    platform: "facebook",
    category: "Connection",
    title: "Facebook not connected",
    message: "Facebook not connected for this account. Connect in Settings → Connections.",
  },
  {
    id: "instagram-not-connected",
    platform: "instagram",
    category: "Connection",
    title: "Instagram not connected",
    message: "Instagram not connected for this account. Connect in Settings → Connections.",
  },
  {
    id: "facebook-no-messenger-conversations",
    platform: "facebook",
    category: "Connection",
    title: "No Messenger conversations",
    message: "Meta returned no Facebook Messenger conversations. If you expect DMs, confirm this is the correct Page and that Page messaging access is enabled.",
  },
  {
    id: "instagram-no-dm-conversations",
    platform: "instagram",
    category: "Connection",
    title: "No Instagram conversations",
    message: "Meta returned no Instagram conversations. If you expect DMs, enable Allow Access to Messages in Instagram Settings > Messages and story replies > Message controls > Connected tools.",
  },
  {
    id: "connections-managed-in-profile",
    platform: "General",
    category: "Connection",
    title: "Manage connections",
    message: "Connect or disconnect your social accounts from Profile.",
  },
  {
    id: "settings-device-only",
    platform: "General",
    category: "Storage",
    title: "Settings saved on this device only",
    message: "Settings saved on this device only",
  },
  {
    id: "inbox-settings-migration",
    platform: "General",
    category: "Storage",
    title: "Inbox storage setup",
    message: "Inbox settings and server cache need the Supabase cache/settings migration. Using the default page size for now.",
  },
  {
    id: "settings-storage-migration",
    platform: "General",
    category: "Storage",
    title: "Settings storage setup",
    message: "Settings and server caching are unavailable until the Supabase cache/settings migration is applied.",
  },
  {
    id: "cache-storage-migration",
    platform: "General",
    category: "Storage",
    title: "Cache storage setup",
    message: "Cache storage is unavailable until the Supabase cache/settings migration is applied.",
  },
  {
    id: "saved-inbox-fallback",
    platform: "General",
    category: "Data",
    title: "Saved inbox data",
    message: "Showing saved data from <last synced time>.",
  },
  {
    id: "no-saved-inbox-data",
    platform: "General",
    category: "Data",
    title: "No saved inbox data",
    message: "No saved data is available.",
  },
  {
    id: "ai-reply-suggestions",
    platform: "General",
    category: "Data",
    title: "AI reply suggestions",
    message: `${geminiAiConsentText} Google is the default data processor; Anthropic's API is used only if configured instead. AI is optional.`,
  },
  {
    id: "temporary-post-media",
    platform: "General",
    category: "Storage",
    title: "Temporary post media",
    message: "Media selected for publishing is stored in a private bucket temporarily, then deleted after successful publishing or within 24 hours. Short-lived media URLs expire after one hour.",
  },
  {
    id: "post-ai-media",
    platform: "General",
    category: "Data",
    title: "AI post suggestions",
    message: "The configured AI provider receives text notes and post text only. Media files are never sent to AI.",
  },
] as const satisfies readonly NoticeDefinition[];

export type Notice = (typeof notices)[number];
export type NoticeId = Notice["id"];

const noticesById = new Map<string, Notice>(notices.map((notice) => [notice.id, notice]));

export function getNoticeById(id: NoticeId): Notice {
  const notice = noticesById.get(id);
  if (!notice) throw new Error(`Unknown notice: ${id}`);
  return notice;
}

export function findNoticeByMessage(message: string): Notice | undefined {
  return notices.find((notice) => notice.message === message);
}
