"use client";

import Link from "next/link";
import { useSession } from "next-auth/react";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  Archive,
  AlertCircle,
  ChevronDown,
  ExternalLink,
  Filter,
  MessageCircle,
  Copy,
  Heart,
  EyeOff,
  Trash2,
  RefreshCw,
  Search,
  Send,
  Star,
} from "lucide-react";
import type {
  ConnectionStatus,
  InboxMessage,
  InboxReply,
  PlatformName,
} from "@/lib/platforms/types";
import AuthButtons from "@/components/auth-buttons";
import Avatar from "@/components/avatar";
import ConversationChat, { type DmConversation } from "@/components/conversation-chat";
import ConversationRow from "@/components/conversation-row";
import { GmailThreadRow, GmailThreadView } from "@/components/gmail-mail-view";
import DropdownMenu from "@/components/dropdown-menu";
import PlatformIcon from "@/components/platform-icon";
import { getConversationKey } from "@/lib/platforms/conversation-key";
import NoticeInfo from "@/components/notice-info";
import ErrorDetails from "@/components/error-details";
import AiReplySuggestions from "@/components/ai-reply-suggestions";
import FilterPanel, {
  type FilterPanelDropdown,
  type FilterPanelSection,
} from "@/components/filter-panel";
import { useUnreadCount } from "@/components/unread-count-provider";
import { useScrollLock } from "@/lib/use-scroll-lock";
import { readClientCache, writeClientCache } from "@/lib/client-cache";
import { defaultFilterDefaults, type SavedInboxFilters } from "@/lib/app-settings";
import { useFilterDefaults } from "@/lib/use-filter-defaults";
import type { NoticeId } from "@/lib/notices";

type InboxResponse = {
  messages: InboxMessage[];
  connected: PlatformName[];
  platformStatuses?: Record<PlatformName, { status: ConnectionStatus; message?: string }>;
  unreadCount?: number;
  nextCursor?: string | null;
  lastSyncedAt?: string | null;
  lastUpdated?: string;
  fallbacks?: Partial<Record<PlatformName, {
    lastSyncedAt?: string;
    reason: string;
  }>>;
  gmailCooldownUntil?: number | null;
  errors: Array<{
    platform: PlatformName;
    message: string;
    details?: string;
    status?: number;
    code?: number;
    kind?: "notice";
    reconnect?: boolean;
    noticeId?: NoticeId;
  }>;
  stateError?: string;
};
type SavedReply = { id: string; text: string };
type MessageAction = "hide" | "delete" | "like";

type PlatformFilter = "all" | PlatformName;
type TypeFilter = "all" | "comment" | "dm";
type ReadFilter = "all" | "unread";
type StatusFilter = "inbox" | "starred" | "done";
type StateAction = "read" | "unread" | "star" | "unstar" | "done" | "undone" | "replied";
type GmailLabelChanges = { isRead?: boolean; isStarred?: boolean; isDone?: boolean };
type PendingGmailState = {
  id: string;
  changes: GmailLabelChanges;
  previous: GmailLabelChanges;
  unreadDelta: number;
};
type DateFilter = "all" | "today" | "7days" | "30days";
type SortOrder = "newest" | "oldest";
type InboxFilters = SavedInboxFilters;

type InboxRow =
  | { kind: "heading"; key: string; label: string; count: number }
  | { kind: "group-heading"; key: string; label: string }
  | { kind: "comment"; key: string; time: number; message: InboxMessage }
  | { kind: "conversation"; key: string; time: number; conversation: DmConversation };

const platformFilters: PlatformFilter[] = ["all", "youtube", "facebook", "instagram", "gmail", "tiktok"];
const readFilters: ReadFilter[] = ["all", "unread"];
const statusFilters: StatusFilter[] = ["inbox", "starred", "done"];
const dateFilters: Array<{ value: DateFilter; label: string }> = [
  { value: "all", label: "Any time" },
  { value: "today", label: "Today" },
  { value: "7days", label: "7 days" },
  { value: "30days", label: "30 days" },
];
const defaultInboxFilters = defaultFilterDefaults.inbox;

function messageTime(message: InboxMessage) {
  return Date.parse(message.time) || 0;
}

function isUnreadMessage(message: InboxMessage) {
  return !message.isRead && !(message.type === "dm" && message.senderName === "You");
}

function groupDirectMessages(messages: InboxMessage[]): DmConversation[] {
  const groups = new Map<string, InboxMessage[]>();
  for (const message of messages) {
    if (message.type !== "dm") continue;
    const key = getConversationKey(message);
    groups.set(key, [...(groups.get(key) ?? []), message]);
  }

  return [...groups.entries()].map(([key, conversationMessages]) => {
    const orderedMessages = [...conversationMessages].sort((a, b) => messageTime(a) - messageTime(b));
    const latestMessage = orderedMessages[orderedMessages.length - 1];
    const participantMessage = [...orderedMessages]
      .reverse()
      .find((message) => message.senderName !== "You");
    return {
      key,
      platform: latestMessage.platform,
      messages: orderedMessages,
      latestMessage,
      senderName: participantMessage?.senderName || "Unknown user",
      senderPhoto: participantMessage?.senderPhoto || "",
      unreadCount: orderedMessages.filter(isUnreadMessage).length,
      isStarred: orderedMessages.some((message) => message.isStarred),
      isDone: orderedMessages.some((message) => message.isDone),
      isReplied: orderedMessages.some((message) => message.isReplied),
    };
  });
}

function conversationSearchMatches(conversation: DmConversation, query: string) {
  return (
    `${conversation.senderName} ${conversation.latestMessage.senderEmail ?? ""}`
      .toLocaleLowerCase()
      .includes(query) ||
    conversation.messages.some((message) =>
      [
        message.subject ?? "",
        message.snippet ?? "",
        message.text,
        message.senderEmail ?? "",
        ...(message.replies ?? []).flatMap((reply) => [
          reply.senderName,
          reply.senderEmail ?? "",
          reply.snippet ?? "",
          reply.text,
        ]),
      ]
        .join(" ")
        .toLocaleLowerCase()
        .includes(query),
    )
  );
}

export default function InboxPage() {
  const { data: session, status } = useSession();
  const pathname = usePathname();
  const { unreadCount: sharedUnreadCount, setUnreadCount } = useUnreadCount();
  const userId = session?.user?.id;
  const filterDefaults = useFilterDefaults(userId, "inbox");
  const [data, setData] = useState<InboxResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [platformFilter, setPlatformFilter] = useState<PlatformFilter>("all");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("dm");
  const [readFilter, setReadFilter] = useState<ReadFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("inbox");
  const [dateFilter, setDateFilter] = useState<DateFilter>("all");
  const [sortOrder, setSortOrder] = useState<SortOrder>("newest");
  const [stateActionError, setStateActionError] = useState("");
  const [gmailQuotaDetails, setGmailQuotaDetails] = useState("");
  const [gmailCooldownUntil, setGmailCooldownUntil] = useState<number | null>(null);
  const [cooldownClock, setCooldownClock] = useState(0);
  const [hideNoPageCard, setHideNoPageCard] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const previousPathname = useRef(pathname);
  const [draftFilters, setDraftFilters] = useState<InboxFilters>(defaultInboxFilters);
  const [filtersReady, setFiltersReady] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [currentTime, setCurrentTime] = useState(0);
  const [savedReplies, setSavedReplies] = useState<SavedReply[]>([]);
  const [newSavedReply, setNewSavedReply] = useState("");
  const [savedReplyError, setSavedReplyError] = useState("");
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [refreshIntervalMinutes, setRefreshIntervalMinutes] = useState(5);
  const [cacheEnabled, setCacheEnabled] = useState(
    () => typeof window === "undefined" || window.localStorage.getItem("social-inbox-cache-enabled") !== "false",
  );
  const [cacheError, setCacheError] = useState("");
  const [selectedMessageKey, setSelectedMessageKey] = useState("");
  const [selectedConversationKey, setSelectedConversationKey] = useState<string | null>(null);
  const handledNotificationRef = useRef<string | null>(null);
  const requestedNotificationRef = useRef<string | null>(null);
  const [openedUnreadThreadKey, setOpenedUnreadThreadKey] = useState<string | null>(null);
  const [conversationCursors, setConversationCursors] = useState<Record<string, string | null>>({});
  const searchInputRef = useRef<HTMLInputElement>(null);
  const messageElements = useRef(new Map<string, HTMLElement>());
  const inboxListRef = useRef<HTMLDivElement>(null);
  const pendingGmailStates = useRef(new Map<string, PendingGmailState>());
  const gmailStateTimer = useRef<number | null>(null);
  useScrollLock(sidebarOpen);

  useEffect(() => {
    if (previousPathname.current === pathname) return;
    previousPathname.current = pathname;
    setSidebarOpen(false);
  }, [pathname]);

  useEffect(() => {
    const desktopViewport = window.matchMedia("(min-width: 768px)");
    const closeDrawerOnDesktop = (event: MediaQueryListEvent) => {
      if (event.matches) setSidebarOpen(false);
    };
    desktopViewport.addEventListener("change", closeDrawerOnDesktop);
    return () => desktopViewport.removeEventListener("change", closeDrawerOnDesktop);
  }, []);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("social-inbox-inbox-filters");
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<InboxFilters>;
        const restored: InboxFilters = {
          platform: platformFilters.includes(parsed.platform as PlatformFilter) ? parsed.platform as PlatformFilter : "all",
          type: parsed.type === "comment" || parsed.type === "all" ? parsed.type : "dm",
          read: parsed.read === "unread" ? "unread" : "all",
          status: statusFilters.includes(parsed.status as StatusFilter) ? parsed.status as StatusFilter : "inbox",
          date: dateFilters.some((item) => item.value === parsed.date) ? parsed.date as DateFilter : "all",
          sort: parsed.sort === "oldest" ? "oldest" : "newest",
        };
        setPlatformFilter(restored.platform);
        setTypeFilter(restored.type);
        setReadFilter(restored.read);
        setStatusFilter(restored.status);
        setDateFilter(restored.date);
        setSortOrder(restored.sort);
        setDraftFilters(restored);
      }
    } catch (error) {
      console.error("Could not restore inbox filters:", error);
    } finally {
      setFiltersReady(true);
    }
  }, []);

  useEffect(() => {
    if (!filtersReady || !filterDefaults.ready || !filterDefaults.hasSavedDefault) return;
    const saved = filterDefaults.defaultFilters;
    setPlatformFilter(saved.platform);
    setTypeFilter(saved.type);
    setReadFilter(saved.read);
    setStatusFilter(saved.status);
    setDateFilter(saved.date);
    setSortOrder(saved.sort);
    setDraftFilters(saved);
  }, [
    filterDefaults.defaultFilters,
    filterDefaults.hasSavedDefault,
    filterDefaults.ready,
    filtersReady,
  ]);

  useEffect(() => {
    if (!filtersReady) return;
    window.localStorage.setItem("social-inbox-inbox-filters", JSON.stringify({
      platform: platformFilter,
      type: typeFilter,
      read: readFilter,
      status: statusFilter,
      date: dateFilter,
      sort: sortOrder,
    }));
  }, [dateFilter, filtersReady, platformFilter, readFilter, sortOrder, statusFilter, typeFilter]);
  const [replyText, setReplyText] = useState<Record<string, string>>({});
  const [replyOpen, setReplyOpen] = useState<Record<string, boolean>>({});
  const [expandedText, setExpandedText] = useState<Record<string, boolean>>({});
  const [replying, setReplying] = useState<Record<string, boolean>>({});
  const [replyStatus, setReplyStatus] = useState<Record<string, string>>({});
  const [openReplies, setOpenReplies] = useState<Record<string, boolean>>({});

  const flushGmailStates = useCallback(async () => {
    if (gmailStateTimer.current !== null) {
      window.clearTimeout(gmailStateTimer.current);
      gmailStateTimer.current = null;
    }
    const pending = [...pendingGmailStates.current.values()];
    pendingGmailStates.current.clear();
    const updates = pending.flatMap((item) => {
      const changes = Object.fromEntries(
        Object.entries(item.changes).filter(
          ([field, value]) => item.previous[field as keyof GmailLabelChanges] !== value,
        ),
      ) as GmailLabelChanges;
      return Object.keys(changes).length > 0
        ? [{ ...item, changes }]
        : [];
    });
    if (updates.length === 0) return;

    let quotaFailure = false;
    try {
      const response = await fetch("/api/inbox/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: updates.map(({ id, changes }) => ({
            platform: "gmail",
            id,
            changes,
          })),
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        if (result.quotaError) {
          quotaFailure = true;
          setGmailQuotaDetails(result.details || result.error || "");
          setGmailCooldownUntil(Number(result.quotaCooldownUntil) || null);
        }
        throw new Error(result.error || "Could not save inbox status.");
      }
    } catch (error) {
      const unreadDelta = updates.reduce((total, item) => total + item.unreadDelta, 0);
      if (unreadDelta !== 0) {
        setUnreadCount((current) => Math.max(0, current + unreadDelta));
      }
      const messageFields: Record<keyof GmailLabelChanges, keyof InboxMessage> = {
        isRead: "isRead",
        isStarred: "isStarred",
        isDone: "isDone",
      };
      setData((current) =>
        current && {
          ...current,
          unreadCount: current.unreadCount === undefined
            ? undefined
            : Math.max(0, current.unreadCount + unreadDelta),
          messages: current.messages.map((message) => {
            const pendingItem = updates.find(
              (item) => item.id === message.id && message.platform === "gmail",
            );
            if (!pendingItem) return message;
            const restored = { ...message };
            for (const [field, value] of Object.entries(pendingItem.changes) as [
              keyof GmailLabelChanges,
              boolean,
            ][]) {
              const property = messageFields[field];
              if (restored[property] === value && pendingItem.previous[field] !== undefined) {
                Object.assign(restored, { [property]: pendingItem.previous[field] });
              }
            }
            return restored;
          }),
        },
      );
      if (!quotaFailure) {
        setStateActionError(error instanceof Error ? error.message : "Could not save inbox status.");
      }
    }
  }, [setUnreadCount]);

  const updateMessagesState = useCallback(async (messages: InboxMessage[], action: StateAction) => {
    if (messages.length === 0) return;
    const field =
      action === "star" || action === "unstar"
        ? "isStarred"
        : action === "done" || action === "undone"
          ? "isDone"
          : action === "replied"
            ? "isReplied"
            : "isRead";
    const nextValue =
      action === "star" || action === "done" || action === "replied" || action === "read";
    const itemKeys = new Set(
      messages.map((message) => `${message.platform}:${message.id}`),
    );
    const previousValues = new Map(
      messages.map((message) => [
        `${message.platform}:${message.id}`,
        message[field] ?? false,
      ]),
    );
    const unreadDelta = action === "read"
      ? messages.filter(isUnreadMessage).length
      : action === "unread"
        ? -messages.filter((message) => !isUnreadMessage(message)).length
        : 0;
    if (unreadDelta !== 0) {
      setUnreadCount((current) => Math.max(0, current - unreadDelta));
    }
    setData((current) =>
      current && {
        ...current,
        unreadCount: current.unreadCount === undefined
          ? undefined
          : Math.max(0, current.unreadCount - unreadDelta),
        messages: current.messages.map((item) =>
          itemKeys.has(`${item.platform}:${item.id}`)
            ? { ...item, [field]: nextValue }
            : item,
        ),
      },
    );
    setStateActionError("");
    setGmailQuotaDetails("");
    const gmailStateKey: keyof GmailLabelChanges | null =
      action === "read" || action === "unread"
        ? "isRead"
        : action === "star" || action === "unstar"
          ? "isStarred"
          : action === "done" || action === "undone"
            ? "isDone"
            : null;
    const deferredGmailMessages = gmailStateKey
      ? messages.filter((message) => message.platform === "gmail")
      : [];
    for (const message of deferredGmailMessages) {
      const key = `${message.platform}:${message.id}`;
      const queued = pendingGmailStates.current.get(key);
      const changes = { ...(queued?.changes ?? {}) };
      const previous = { ...(queued?.previous ?? {}) };
      if (previous[gmailStateKey!] === undefined) {
        previous[gmailStateKey!] = previousValues.get(key) ?? false;
      }
      changes[gmailStateKey!] = nextValue;
      const messageUnreadDelta = action === "read"
        ? isUnreadMessage(message) ? 1 : 0
        : action === "unread"
          ? isUnreadMessage(message) ? 0 : -1
          : 0;
      pendingGmailStates.current.set(key, {
        id: message.id,
        changes,
        previous,
        unreadDelta: (queued?.unreadDelta ?? 0) + messageUnreadDelta,
      });
    }
    if (deferredGmailMessages.length > 0) {
      if (gmailStateTimer.current !== null) window.clearTimeout(gmailStateTimer.current);
      gmailStateTimer.current = window.setTimeout(() => {
        void flushGmailStates();
      }, 500);
    }

    const deferredKeys = new Set(deferredGmailMessages.map(
      (message) => `${message.platform}:${message.id}`,
    ));
    const immediateMessages = messages.filter(
      (message) => !deferredKeys.has(`${message.platform}:${message.id}`),
    );
    if (immediateMessages.length === 0) return;
    const immediateKeys = new Set(
      immediateMessages.map((message) => `${message.platform}:${message.id}`),
    );
    const immediateUnreadDelta = action === "read"
      ? immediateMessages.filter(isUnreadMessage).length
      : action === "unread"
        ? -immediateMessages.filter((message) => !isUnreadMessage(message)).length
        : 0;
    try {
      const response = await fetch("/api/inbox/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          items: immediateMessages.map((message) => ({
            platform: message.platform,
            id: message.id,
          })),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not save inbox status.");
    } catch (error) {
      if (immediateUnreadDelta !== 0) {
        setUnreadCount((current) => Math.max(0, current + immediateUnreadDelta));
      }
      setData((current) =>
        current && {
          ...current,
          unreadCount: current.unreadCount === undefined
            ? undefined
            : current.unreadCount + immediateUnreadDelta,
          messages: current.messages.map((item) =>
            immediateKeys.has(`${item.platform}:${item.id}`)
              ? {
                  ...item,
                  [field]: previousValues.get(`${item.platform}:${item.id}`) ?? false,
                }
              : item,
          ),
        },
      );
      setStateActionError(error instanceof Error ? error.message : "Could not save inbox status.");
    }
  }, [flushGmailStates, setUnreadCount]);

  const updateMessageState = useCallback(async (message: InboxMessage, action: StateAction) => {
    await updateMessagesState([message], action);
  }, [updateMessagesState]);

  const markMessagesAsRead = useCallback(async (messages: InboxMessage[]) => {
    await updateMessagesState(messages.filter(isUnreadMessage), "read");
  }, [updateMessagesState]);

  const markAsRead = useCallback(async (message: InboxMessage) => {
    if (isUnreadMessage(message)) await markMessagesAsRead([message]);
  }, [markMessagesAsRead]);

  const loadConversationMessages = useCallback(async (
    conversation: DmConversation,
    cursor: string | null = null,
  ) => {
    if (
      conversation.platform === "gmail" &&
      !cursor &&
      conversation.messages.some((message) => message.replies !== undefined)
    ) {
      return;
    }
    const query = new URLSearchParams({
      type: "dms",
      conversation: conversation.key,
    });
    if (cursor) query.set("cursor", cursor);
    try {
      let loadedMessages: InboxMessage[];
      let nextCursor: string | null = null;
      if (conversation.platform === "gmail" && !cursor) {
        const latest = conversation.latestMessage;
        const target = latest.replyTarget;
        if (
          target?.kind !== "gmail-dm" ||
          !latest.gmailHistoryId
        ) {
          throw new Error("Gmail thread metadata is incomplete. Refresh the inbox and try again.");
        }
        const threadQuery = new URLSearchParams({
          accountId: target.accountId,
          threadId: target.id,
          historyId: latest.gmailHistoryId,
        });
        const response = await fetch(
          `/api/inbox/gmail/thread?${threadQuery.toString()}`,
          { cache: "no-store" },
        );
        const result = await response.json() as {
          message?: InboxMessage;
          error?: string;
          quotaError?: boolean;
          details?: string;
          quotaCooldownUntil?: number;
        };
        if (!response.ok || !result.message) {
          if (result.quotaError) {
            setGmailQuotaDetails(result.details || result.error || "");
            setGmailCooldownUntil(Number(result.quotaCooldownUntil) || null);
            return;
          }
          throw new Error(result.error || "Could not load this Gmail thread.");
        }
        loadedMessages = [result.message];
      } else {
        const response = await fetch(`/api/inbox?${query.toString()}`, { cache: "no-store" });
        const result = await response.json() as InboxResponse & { error?: string };
        if (!response.ok) throw new Error(result.error || "Could not load conversation messages.");
        loadedMessages = result.messages;
        nextCursor = result.nextCursor ?? null;
      }
      setData((current) => {
        if (!current) return current;
        const currentMessages = new Map(
          current.messages.map((message) => [`${message.platform}:${message.id}`, message]),
        );
        const mergedMessages = loadedMessages.map((message) => {
          const existing = currentMessages.get(`${message.platform}:${message.id}`);
          return existing
            ? {
                ...message,
                isRead: existing.isRead ?? message.isRead,
                isDone: existing.isDone ?? message.isDone,
                isStarred: existing.isStarred ?? message.isStarred,
                isReplied: existing.isReplied ?? message.isReplied,
              }
            : message;
        });
        return {
          ...current,
          messages: [
            ...new Map(
              [...current.messages, ...mergedMessages].map((message) => [
                `${message.platform}:${message.id}`,
                message,
              ]),
            ).values(),
          ],
        };
      });
      setConversationCursors((current) => ({
        ...current,
        [conversation.key]: nextCursor,
      }));
    } catch (error) {
      setStateActionError(error instanceof Error ? error.message : "Could not load conversation messages.");
    }
  }, []);

  const openConversation = useCallback(async (conversation: DmConversation) => {
    const keepUnreadPosition = conversation.platform === "gmail" &&
      (conversation.unreadCount > 0 || conversation.key === openedUnreadThreadKey);
    setSelectedConversationKey(conversation.key);
    setOpenedUnreadThreadKey(keepUnreadPosition ? conversation.key : null);
    void loadConversationMessages(conversation);
    setSelectedMessageKey("");
    await markMessagesAsRead(conversation.messages);
  }, [loadConversationMessages, markMessagesAsRead, openedUnreadThreadKey]);

  async function loadOlderConversation(conversation: DmConversation) {
    const cursor = conversationCursors[conversation.key];
    if (cursor) await loadConversationMessages(conversation, cursor);
  }

  async function updateConversationState(
    conversation: DmConversation,
    action: StateAction,
  ) {
    await updateMessagesState(conversation.messages, action);
  }

  const loadInbox = useCallback(async (force = false, cursor: string | null = null) => {
    if (cursor) setLoadingMore(true);
    else setLoading(true);
    try {
      const query = new URLSearchParams();
      if (force) query.set("refresh", "1");
      if (cursor) query.set("cursor", cursor);
      const response = await fetch(`/api/inbox${query.size ? `?${query.toString()}` : ""}`, { cache: "no-store" });
      if (!response.ok) {
        setData((current) => ({
          messages: current?.messages ?? [],
          connected: current?.connected ?? [],
          errors: [{ platform: "youtube", message: "Please sign in again." }],
        }));
        return;
      }
      const result = await response.json() as InboxResponse;
      setGmailCooldownUntil(result.gmailCooldownUntil ?? null);
      const gmailBusyError = result.errors.find(
        (error) => error.platform === "gmail" && error.message.startsWith("Gmail is busy."),
      );
      setGmailQuotaDetails(gmailBusyError?.details ?? "");
      if (cursor) {
        setData((current) => current && ({
          ...result,
          messages: [
            ...new Map(
              [...current.messages, ...result.messages].map((message) => [
                `${message.platform}:${message.id}`,
                message,
              ]),
            ).values(),
          ],
        }));
      } else {
        const preserveNotificationMessages = new URLSearchParams(window.location.search)
          .has("notificationConversation");
        setData((current) => {
          if (!preserveNotificationMessages || !current) return result;
          const messages = new Map(
            result.messages.map((message) => [`${message.platform}:${message.id}`, message]),
          );
          for (const message of current.messages) {
            const key = `${message.platform}:${message.id}`;
            if (!messages.has(key)) messages.set(key, message);
          }
          return { ...result, messages: [...messages.values()] };
        });
        if (session?.user?.id && cacheEnabled) {
          void writeClientCache(session.user.id, "inbox", result).catch((error: unknown) => {
            setCacheError(error instanceof Error ? error.message : "Could not save inbox data to this device.");
          });
        }
      }
      setNextCursor(result.nextCursor ?? null);
      const syncedAt = Date.parse(result.lastSyncedAt ?? result.lastUpdated ?? "");
      setLastSyncedAt(Number.isFinite(syncedAt) ? syncedAt : null);
    } catch {
      setData((current) => ({
        messages: current?.messages ?? [],
        connected: current?.connected ?? [],
        errors: [{ platform: "youtube", message: "The inbox could not be reached." }],
      }));
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [session?.user?.id, cacheEnabled]);

  useEffect(() => {
    if (status !== "authenticated") return;
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") void loadInbox();
    };
    refreshWhenVisible();
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => document.removeEventListener("visibilitychange", refreshWhenVisible);
  }, [status, loadInbox]);

  useEffect(() => {
    if (status !== "authenticated") return;
    if (refreshIntervalMinutes === 0) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadInbox();
    }, Math.max(refreshIntervalMinutes, 5) * 60_000);
    return () => window.clearInterval(timer);
  }, [status, loadInbox, refreshIntervalMinutes]);

  useEffect(() => {
    if (!gmailCooldownUntil || gmailCooldownUntil <= cooldownClock) return;
    const timer = window.setInterval(() => setCooldownClock(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [cooldownClock, gmailCooldownUntil]);

  useEffect(() => {
    if (gmailCooldownUntil && cooldownClock >= gmailCooldownUntil) {
      setGmailCooldownUntil(null);
      setGmailQuotaDetails("");
    }
  }, [cooldownClock, gmailCooldownUntil]);

  useEffect(() => () => {
    if (gmailStateTimer.current !== null) window.clearTimeout(gmailStateTimer.current);
    void flushGmailStates();
  }, [flushGmailStates]);

  useEffect(() => {
    if (status !== "authenticated" || !session?.user?.id) return;
    let active = true;
    void readClientCache<InboxResponse>(session.user.id, "inbox")
      .then((cached) => {
        if (active && cached && cacheEnabled) {
          setData(cached.data);
          setNextCursor(cached.data.nextCursor ?? null);
          const syncedAt = Date.parse(
            cached.data.lastSyncedAt ?? cached.data.lastUpdated ?? "",
          );
          setLastSyncedAt(Number.isFinite(syncedAt) ? syncedAt : cached.savedAt);
        }
      })
      .catch((error: unknown) => {
        if (active) setCacheError(error instanceof Error ? error.message : "Could not read this device's cache.");
      });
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
          if (typeof result.settings?.avatarStyle === "string") {
            window.localStorage.setItem("social-inbox-avatar-style", result.settings.avatarStyle);
            window.dispatchEvent(new Event("social-inbox-avatar-style-change"));
          }
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [status, session?.user?.id, cacheEnabled]);

  useEffect(() => {
    if (status !== "authenticated") return;
    let active = true;
    void fetch("/api/saved-replies", { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Could not load saved replies.");
        if (active) setSavedReplies(result.replies);
      })
      .catch((error: unknown) => {
        if (active) setSavedReplyError(error instanceof Error ? error.message : "Could not load saved replies.");
      });
    return () => {
      active = false;
    };
  }, [status]);

  useEffect(() => {
    const updateClock = () => setCurrentTime(Date.now());
    setCooldownClock(Date.now());
    updateClock();
    const timer = window.setInterval(updateClock, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  async function sendReply(
    message: InboxMessage,
    composerKey = `${message.platform}-${message.id}`,
    conversation?: DmConversation,
  ) {
    const key = composerKey;
    const text = replyText[key]?.trim();
    if (!text) return;
    const lastIncomingMessage = conversation?.messages
      .filter((item) => item.senderName !== "You")
      .at(-1);

    setReplying((current) => ({ ...current, [key]: true }));
    setReplyStatus((current) => ({ ...current, [key]: "" }));
    try {
      const response = await fetch("/api/reply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message,
          text,
          lastIncomingTime: lastIncomingMessage?.time,
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        if (result.quotaError) {
          setGmailQuotaDetails(result.details || result.error || "");
          setGmailCooldownUntil(Number(result.quotaCooldownUntil) || null);
          return;
        }
        throw new Error(result.error || "The reply could not be sent.");
      }
      setReplyText((current) => ({ ...current, [key]: "" }));
      setReplyStatus((current) => ({ ...current, [key]: "Reply sent." }));
      void updateMessageState(message, "replied");
      if (message.type === "comment") {
        const reply: InboxReply = result.reply ?? {
          id: `local-${Date.now()}`,
          senderName: session?.user?.name || "You",
          senderPhoto: session?.user?.image || "",
          text,
          time: new Date().toISOString(),
          isMe: true,
        };
        setData((current) => current && ({
          ...current,
          messages: current.messages.map((item) =>
            item.id === message.id && item.platform === message.platform
              ? {
                  ...item,
                  replies: [...(item.replies ?? []), reply],
                }
              : item,
          ),
        }));
        setOpenReplies((current) => ({ ...current, [key]: true }));
      } else if (message.platform === "gmail") {
        const reply: InboxReply = result.reply;
        setData((current) =>
          current && {
            ...current,
            messages: current.messages.map((item) =>
              item.id === message.id && item.platform === "gmail"
                ? {
                    ...item,
                    time: reply.time,
                    text: `You: ${text}`,
                    snippet: `You: ${text}`,
                    isRead: true,
                    isReplied: true,
                    replies: [...(item.replies ?? []), reply],
                  }
                : item,
            ),
          },
        );
      } else {
        const sentMessage: InboxMessage = {
          id: `local-${Date.now()}`,
          platform: message.platform,
          type: "dm",
          senderName: "You",
          senderPhoto: session?.user?.image || "",
          text,
          time: new Date().toISOString(),
          link: message.link,
          isRead: true,
          isDone: conversation?.isDone ?? message.isDone,
          isStarred: conversation?.isStarred ?? message.isStarred,
          isReplied: true,
          replyTarget: message.replyTarget,
        };
        setData((current) =>
          current && {
            ...current,
            messages: [...current.messages, sentMessage],
          },
        );
      }
    } catch (error) {
      setReplyStatus((current) => ({
        ...current,
        [key]: error instanceof Error ? error.message : "The reply could not be sent.",
      }));
    } finally {
      setReplying((current) => ({ ...current, [key]: false }));
    }
  }

  async function saveReplyTemplate() {
    const text = newSavedReply.trim();
    if (!text) return;
    setSavedReplyError("");
    try {
      const response = await fetch("/api/saved-replies", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not save this reply.");
      setSavedReplies((current) => [result.reply, ...current]);
      setNewSavedReply("");
    } catch (error) {
      setSavedReplyError(error instanceof Error ? error.message : "Could not save this reply.");
    }
  }

  async function performMessageAction(message: InboxMessage, action: MessageAction) {
    const key = `${message.platform}-${message.id}`;
    if (action === "hide" || action === "delete") {
      const verb = action === "hide" ? "hide" : "delete";
      if (!window.confirm(`Are you sure you want to ${verb} this comment on ${message.platform}?`)) {
        return;
      }
    }

    setStateActionError("");
    try {
      const response = await fetch("/api/message-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, action }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || `Could not ${action} this comment.`);
      if (action === "hide" || action === "delete") {
        setData((current) =>
          current && {
            ...current,
            messages: current.messages.filter(
              (item) => item.platform !== message.platform || item.id !== message.id,
            ),
          },
        );
      } else {
        setReplyStatus((current) => ({ ...current, [key]: "Comment liked." }));
      }
    } catch (error) {
      setStateActionError(error instanceof Error ? error.message : `Could not ${action} this comment.`);
    }
  }

  const allMessages = useMemo(() => data?.messages ?? [], [data?.messages]);
  const allConversations = useMemo(
    () => groupDirectMessages(allMessages),
    [allMessages],
  );
  useEffect(() => {
    if (!data) return;
    const params = new URLSearchParams(window.location.search);
    const platform = params.get("notificationPlatform");
    const conversationId = params.get("notificationConversation");
    if (
      !platform ||
      !conversationId ||
      !platformFilters.includes(platform as PlatformFilter)
    ) return;
    const target = `${platform}:${conversationId}`;
    if (handledNotificationRef.current === target) return;

    const conversation = allConversations.find(
      (item) => item.platform === platform && item.key === conversationId,
    );
    if (conversation) {
      handledNotificationRef.current = target;
      setPlatformFilter(conversation.platform);
      setTypeFilter("dm");
      setStatusFilter(conversation.isDone ? "done" : "inbox");
      void openConversation(conversation);
      return;
    }

    const message = allMessages.find(
      (item) => item.platform === platform && item.type === "comment" && item.id === conversationId,
    );
    if (message) {
      handledNotificationRef.current = target;
      setPlatformFilter(message.platform);
      setTypeFilter("comment");
      setStatusFilter(message.isDone ? "done" : "inbox");
      setSelectedConversationKey(null);
      setOpenedUnreadThreadKey(null);
      setSelectedMessageKey(`${message.platform}-${message.id}`);
      void markAsRead(message);
      return;
    }

    if (requestedNotificationRef.current === target) return;
    requestedNotificationRef.current = target;
    void (async () => {
      try {
        const directMessageQuery = new URLSearchParams({
          type: "dms",
          conversation: conversationId,
          refresh: "1",
        });
        const directMessageResponse = await fetch(
          `/api/inbox?${directMessageQuery.toString()}`,
          { cache: "no-store" },
        );
        const directMessageResult = await directMessageResponse.json() as InboxResponse & {
          error?: string;
        };
        if (!directMessageResponse.ok) {
          throw new Error(directMessageResult.error || "Could not load the notification conversation.");
        }
        let targetMessages = directMessageResult.messages;
        if (!targetMessages.some((item) => item.platform === platform && item.type === "dm")) {
          const messageQuery = new URLSearchParams({
            messageId: conversationId,
            messagePlatform: platform,
            refresh: "1",
          });
          const messageResponse = await fetch(`/api/inbox?${messageQuery.toString()}`, {
            cache: "no-store",
          });
          const messageResult = await messageResponse.json() as InboxResponse & { error?: string };
          if (!messageResponse.ok) {
            throw new Error(messageResult.error || "Could not load the notification message.");
          }
          targetMessages = messageResult.messages;
        }
        if (!targetMessages.some((item) => item.platform === platform)) {
          throw new Error("The notification message is no longer available in the inbox.");
        }
        setData((current) => current && ({
          ...current,
          messages: [
            ...new Map(
              [...current.messages, ...targetMessages].map((item) => [
                `${item.platform}:${item.id}`,
                item,
              ]),
            ).values(),
          ],
        }));
      } catch (error) {
        setStateActionError(error instanceof Error
          ? error.message
          : "Could not load the notification message.");
      }
    })();
  }, [allConversations, allMessages, data, markAsRead, openConversation]);
  const activeConversation = useMemo(
    () => allConversations.find((conversation) => conversation.key === selectedConversationKey),
    [allConversations, selectedConversationKey],
  );
  const isUnreadInConversationList = useCallback(
    (conversation: DmConversation) =>
      conversation.unreadCount > 0 || conversation.key === openedUnreadThreadKey,
    [openedUnreadThreadKey],
  );
  const platformMessages = useMemo(
    () => allMessages.filter((message) => platformFilter === "all" || message.platform === platformFilter),
    [allMessages, platformFilter],
  );
  const platformComments = useMemo(
    () => platformMessages.filter((message) => message.type === "comment"),
    [platformMessages],
  );
  const platformConversations = useMemo(
    () => allConversations.filter(
      (conversation) => platformFilter === "all" || conversation.platform === platformFilter,
    ),
    [allConversations, platformFilter],
  );
  const cutoff = useMemo(() => {
    const now = new Date(currentTime);
    if (dateFilter === "today") {
      return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    }
    if (dateFilter === "7days") return now.getTime() - 7 * 24 * 60 * 60 * 1000;
    if (dateFilter === "30days") return now.getTime() - 30 * 24 * 60 * 60 * 1000;
    return undefined;
  }, [currentTime, dateFilter]);
  const filtered = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase();
    return platformComments.filter(
      (message) =>
        typeFilter !== "dm" &&
        (statusFilter === "inbox"
          ? !message.isDone
          : statusFilter === "done"
            ? message.isDone
            : message.isStarred) &&
        (readFilter === "all" || isUnreadMessage(message)) &&
        (cutoff === undefined || messageTime(message) >= cutoff) &&
        (!query ||
          message.senderName.toLocaleLowerCase().includes(query) ||
          message.text.toLocaleLowerCase().includes(query)),
    ).sort((a, b) => {
      const unreadDifference = Number(isUnreadMessage(b)) - Number(isUnreadMessage(a));
      if (unreadDifference !== 0) return unreadDifference;
      const difference = messageTime(a) - messageTime(b);
      return sortOrder === "newest" ? -difference : difference;
    });
  }, [cutoff, platformComments, readFilter, searchQuery, sortOrder, statusFilter, typeFilter]);
  const filteredConversations = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase();
    return platformConversations.filter(
      (conversation) =>
        typeFilter !== "comment" &&
        (statusFilter === "inbox"
          ? !conversation.isDone
          : statusFilter === "done"
            ? conversation.isDone
            : conversation.isStarred) &&
        (readFilter === "all" || isUnreadInConversationList(conversation)) &&
        (cutoff === undefined || messageTime(conversation.latestMessage) >= cutoff) &&
        (!query || conversationSearchMatches(conversation, query)),
    ).sort((a, b) => {
      const unreadDifference =
        Number(isUnreadInConversationList(b)) - Number(isUnreadInConversationList(a));
      if (unreadDifference !== 0) return unreadDifference;
      const difference = messageTime(a.latestMessage) - messageTime(b.latestMessage);
      return sortOrder === "newest" ? -difference : difference;
    });
  }, [cutoff, isUnreadInConversationList, platformConversations, readFilter, searchQuery, sortOrder, statusFilter, typeFilter]);
  const unreadComments = useMemo(
    () => filtered.filter(isUnreadMessage),
    [filtered],
  );
  const readComments = useMemo(
    () => filtered.filter((message) => !isUnreadMessage(message)),
    [filtered],
  );
  const unreadConversations = useMemo(
    () => filteredConversations.filter(isUnreadInConversationList),
    [filteredConversations, isUnreadInConversationList],
  );
  const readConversations = useMemo(
    () => filteredConversations.filter((conversation) => !isUnreadInConversationList(conversation)),
    [filteredConversations, isUnreadInConversationList],
  );
  const rows = useMemo<InboxRow[]>(
    () => [
      ...(filtered.length > 0
        ? [
            { kind: "heading" as const, key: "comments-heading", label: "Comments", count: filtered.length },
            ...(unreadComments.length > 0
              ? [{ kind: "group-heading" as const, key: "comments-unread-heading", label: "Unread" }]
              : []),
            ...unreadComments.map((message) => ({
          kind: "comment" as const,
          key: `${message.platform}-${message.id}`,
          time: messageTime(message),
          message,
            })),
            ...(readComments.length > 0
              ? [{ kind: "group-heading" as const, key: "comments-read-heading", label: "Earlier" }]
              : []),
            ...readComments.map((message) => ({
              kind: "comment" as const,
              key: `${message.platform}-${message.id}`,
              time: messageTime(message),
              message,
            })),
          ]
        : []),
      ...(filteredConversations.length > 0
        ? [
            {
              kind: "heading" as const,
              key: "dms-heading",
              label: "Direct Messages",
              count: filteredConversations.length,
            },
            ...(unreadConversations.length > 0
              ? [{ kind: "group-heading" as const, key: "dms-unread-heading", label: "Unread" }]
              : []),
            ...unreadConversations.map((conversation) => ({
          kind: "conversation" as const,
          key: conversation.key,
          time: messageTime(conversation.latestMessage),
          conversation,
            })),
            ...(readConversations.length > 0
              ? [{ kind: "group-heading" as const, key: "dms-read-heading", label: "Earlier" }]
              : []),
            ...readConversations.map((conversation) => ({
              kind: "conversation" as const,
              key: conversation.key,
              time: messageTime(conversation.latestMessage),
              conversation,
            })),
          ]
        : []),
    ],
    [filtered, filteredConversations, readComments, readConversations, unreadComments, unreadConversations],
  );
  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => inboxListRef.current,
    estimateSize: (index) =>
      rows[index]?.kind === "heading" ? 36 : rows[index]?.kind === "group-heading" ? 28 : 132,
    overscan: 8,
  });
  const platformCounts = useMemo(() => ({
    all: allMessages.filter((message) => message.type === "comment").length + allConversations.length,
    youtube:
      allMessages.filter((message) => message.type === "comment" && message.platform === "youtube").length +
      allConversations.filter((conversation) => conversation.platform === "youtube").length,
    facebook:
      allMessages.filter((message) => message.type === "comment" && message.platform === "facebook").length +
      allConversations.filter((conversation) => conversation.platform === "facebook").length,
    instagram:
      allMessages.filter((message) => message.type === "comment" && message.platform === "instagram").length +
      allConversations.filter((conversation) => conversation.platform === "instagram").length,
    gmail: allConversations.filter((conversation) => conversation.platform === "gmail").length,
    tiktok: allMessages.filter((message) => message.platform === "tiktok").length,
  }), [allConversations, allMessages]);
  const readCounts = useMemo(() => ({
    all: platformComments.length + platformConversations.length,
    unread:
      platformComments.filter(isUnreadMessage).length +
      platformConversations.filter((conversation) => conversation.unreadCount > 0).length,
  }), [platformComments, platformConversations]);
  const statusCounts = useMemo(() => ({
    inbox:
      platformComments.filter((message) => !message.isDone).length +
      platformConversations.filter((conversation) => !conversation.isDone).length,
    starred:
      platformComments.filter((message) => message.isStarred).length +
      platformConversations.filter((conversation) => conversation.isStarred).length,
    done:
      platformComments.filter((message) => message.isDone).length +
      platformConversations.filter((conversation) => conversation.isDone).length,
  }), [platformComments, platformConversations]);
  const typeCounts = useMemo(() => ({
    all: platformComments.length + platformConversations.length,
    comment: platformComments.length,
    dm: platformConversations.length,
  }), [platformComments.length, platformConversations.length]);
  const noItemsForSelectedType =
    platformFilter !== "all" &&
    (typeFilter === "dm"
      ? platformConversations.length === 0
      : typeFilter === "comment"
        ? platformComments.length === 0
        : platformConversations.length + platformComments.length === 0);
  const selectedPlatformLabel = formatFilterLabel(platformFilter, "Platform");
  const hasSuccessfulPlatform = data?.platformStatuses
    ? Object.values(data.platformStatuses).some(({ status: connectionStatus }) => connectionStatus === "connected")
    : Boolean(data?.connected.length);
  const emptyStateTitle = !hasSuccessfulPlatform
    ? "Nothing to show yet. Connect an account to see messages."
    : noItemsForSelectedType
    ? `No ${typeFilter === "dm" ? "DMs" : typeFilter === "comment" ? "comments" : "messages"} for ${selectedPlatformLabel}.`
    : typeFilter === "dm"
      ? "No conversations here"
      : typeFilter === "comment"
        ? "No comments here yet"
        : "No messages here yet";
  const calculatedUnreadCount = useMemo(
    () =>
      allMessages.filter((message) => message.type === "comment" && isUnreadMessage(message)).length +
      allConversations.reduce((count, conversation) => count + conversation.unreadCount, 0),
    [allConversations, allMessages],
  );
  const inboxDataUnreadCount = data?.unreadCount ?? calculatedUnreadCount;
  const unreadCount = sharedUnreadCount;
  useEffect(() => {
    if (data) setUnreadCount(inboxDataUnreadCount);
  }, [data, inboxDataUnreadCount, setUnreadCount]);
  const todayCount = useMemo(() => {
    const now = new Date(currentTime);
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    return allMessages.filter((message) => (Date.parse(message.time) || 0) >= todayStart).length;
  }, [allMessages, currentTime]);
  const repliedCount = useMemo(
    () => allMessages.filter((message) => message.isReplied).length,
    [allMessages],
  );
  const activeFilterCount = [
    platformFilter !== "all",
    typeFilter !== "dm",
    readFilter !== "all",
    statusFilter !== "inbox",
    dateFilter !== "all",
    sortOrder !== "newest",
  ].filter(Boolean).length;

  const updateFilters = useCallback((
    filters: InboxFilters,
    autoSelectType = true,
    platformWasSelected = false,
  ) => {
    const platformChanged = filters.platform !== platformFilter;
    const nextFilters = autoSelectType &&
      (platformChanged || platformWasSelected) &&
      filters.platform !== "all"
      ? {
          ...filters,
          type: filters.platform === "youtube" || filters.platform === "tiktok"
            ? "comment" as const
            : "dm" as const,
        }
      : filters;
    setDraftFilters(nextFilters);
    setPlatformFilter(nextFilters.platform);
    setTypeFilter(nextFilters.type);
    setReadFilter(nextFilters.read);
    setStatusFilter(nextFilters.status);
    setDateFilter(nextFilters.date);
    setSortOrder(nextFilters.sort);
    setSelectedConversationKey(null);
    setOpenedUnreadThreadKey(null);
    setSelectedMessageKey("");
  }, [platformFilter]);

  function selectPlatformFilter(platform: PlatformFilter) {
    updateFilters({ ...draftFilters, platform }, true, true);
  }

  const connectedInboxPlatforms = useMemo(
    () => data?.platformStatuses
      ? (Object.entries(data.platformStatuses) as Array<[PlatformName, { status: ConnectionStatus }]>)
          .filter(([, connection]) =>
            connection.status === "connected",
          )
          .map(([platform]) => platform)
      : data?.connected ?? [],
    [data?.connected, data?.platformStatuses],
  );
  const availableInboxPlatforms = platformFilters.filter(
    (platform) => platform === "all" || connectedInboxPlatforms.includes(platform),
  );
  const needsFacebookPage =
    data?.platformStatuses?.facebook?.status === "no_page" ||
    data?.platformStatuses?.instagram?.status === "no_page";
  const showConnectionChecklist = Boolean(data && allMessages.length === 0);
  const gmailCooldownSeconds = gmailCooldownUntil
    ? Math.max(0, Math.ceil((gmailCooldownUntil - cooldownClock) / 1_000))
    : 0;
  const visibleErrors = (data?.errors ?? []).filter(
    (error) => !error.message.startsWith("Gmail is busy."),
  ).filter((error, index, errors) => {
    const key = error.noticeId
      ? `${error.platform}:notice:${error.noticeId}`
      : error.code !== undefined
        ? `${error.platform}:code:${error.code}`
        : `${error.platform}:message:${error.message}`;
    return errors.findIndex((candidate) => {
      const candidateKey = candidate.noticeId
        ? `${candidate.platform}:notice:${candidate.noticeId}`
        : candidate.code !== undefined
          ? `${candidate.platform}:code:${candidate.code}`
          : `${candidate.platform}:message:${candidate.message}`;
      return candidateKey === key;
    }) === index;
  });

  useEffect(() => {
    if (
      !data ||
      draftFilters.platform === "all" ||
      connectedInboxPlatforms.includes(draftFilters.platform)
    ) return;
    updateFilters({ ...draftFilters, platform: "all" }, false);
  }, [connectedInboxPlatforms, data, draftFilters, updateFilters]);

  function resetToDefault() {
    updateFilters(filterDefaults.defaultFilters, false);
    setSidebarOpen(false);
  }

  const inboxFilterSections: FilterPanelSection[] = [
    {
      title: "Platform",
      value: draftFilters.platform,
      options: availableInboxPlatforms.map((platform) => ({
        value: platform,
        label: formatFilterLabel(platform, "Platform"),
        count: platformCounts[platform],
      })),
      onChange: (value) => {
        const selected = availableInboxPlatforms.find((platform) => platform === value);
        if (selected) selectPlatformFilter(selected);
      },
    },
    {
      title: "Type",
      value: draftFilters.type,
      options: [
        { value: "dm", label: "DMs", count: typeCounts.dm },
        { value: "comment", label: "Comments", count: typeCounts.comment },
      ],
      onChange: (value) => {
        if (value === "dm" || value === "comment") {
          updateFilters({ ...draftFilters, type: value }, false);
        }
      },
    },
    {
      title: "Status",
      value: draftFilters.status,
      options: statusFilters.map((filter) => ({
        value: filter,
        label: formatFilterLabel(filter, "Status"),
        count: statusCounts[filter],
      })),
      onChange: (value) => {
        const selected = statusFilters.find((filter) => filter === value);
        if (selected) updateFilters({ ...draftFilters, status: selected }, false);
      },
    },
    {
      title: "Read status",
      value: draftFilters.read,
      options: readFilters.map((filter) => ({
        value: filter,
        label: formatFilterLabel(filter, "Read status"),
        count: readCounts[filter],
      })),
      onChange: (value) => {
        const selected = readFilters.find((filter) => filter === value);
        if (selected) updateFilters({ ...draftFilters, read: selected }, false);
      },
    },
  ];
  const filterPanelDate: FilterPanelDropdown = {
    title: "Date",
    value: draftFilters.date,
    options: dateFilters,
    onChange: (value) => {
      const selected = dateFilters.find((filter) => filter.value === value);
      if (selected) updateFilters({ ...draftFilters, date: selected.value }, false);
    },
  };
  const filterPanelSort: FilterPanelDropdown = {
    title: "Sort",
    value: draftFilters.sort,
    options: [
      { value: "newest", label: "Newest first" },
      { value: "oldest", label: "Oldest first" },
    ],
    onChange: (value) => {
      if (value === "newest" || value === "oldest") {
        updateFilters({ ...draftFilters, sort: value }, false);
      }
    },
  };
  const filterDefaultLabel = JSON.stringify(draftFilters) === JSON.stringify(filterDefaults.defaultFilters)
    ? "Default filter"
    : "Modified";

  function renderConversationDetail(conversation: DmConversation) {
    const shared = {
      conversation,
      replyText: replyText[conversation.key] ?? "",
      isSending: replying[conversation.key] ?? false,
      replyStatus: replyStatus[conversation.key] ?? "",
      stateError: stateActionError,
      onBack: () => {
        setSelectedConversationKey(null);
        setOpenedUnreadThreadKey(null);
      },
      onReplyTextChange: (text: string) => {
        setReplyText((current) => ({ ...current, [conversation.key]: text }));
        setReplyStatus((current) => ({ ...current, [conversation.key]: "" }));
      },
      onSend: () => void sendReply(
        conversation.latestMessage,
        conversation.key,
        conversation,
      ),
      onToggleStar: () => void updateConversationState(
        conversation,
        conversation.isStarred ? "unstar" : "star",
      ),
      onToggleDone: () => void updateConversationState(
        conversation,
        conversation.isDone ? "undone" : "done",
      ),
    };

    return conversation.platform === "gmail" ? (
      <GmailThreadView
        key={conversation.key}
        {...shared}
        onMarkUnread={() => void updateConversationState(conversation, "unread")}
      />
    ) : (
      <ConversationChat
        {...shared}
        savedReplies={savedReplies}
        currentTime={currentTime}
        visibleCount={conversation.messages.length}
        hasOlder={Boolean(conversationCursors[conversation.key])}
        onLoadOlder={() => void loadOlderConversation(conversation)}
      />
    );
  }

  function renderConversationRow(conversation: DmConversation) {
    const rowProps = {
      conversation,
      isSelected: conversation.key === selectedConversationKey,
      onOpen: () => void openConversation(conversation),
      onToggleStar: () => void updateConversationState(
        conversation,
        conversation.isStarred ? "unstar" : "star",
      ),
      onToggleDone: () => void updateConversationState(
        conversation,
        conversation.isDone ? "undone" : "done",
      ),
    };

    return conversation.platform === "gmail" ? (
      <GmailThreadRow
        key={conversation.key}
        {...rowProps}
        isUnreadOverride={conversation.key === openedUnreadThreadKey}
      />
    ) : (
      <ConversationRow key={conversation.key} {...rowProps} />
    );
  }

  useEffect(() => {
    document.title = unreadCount > 0 ? `(${unreadCount}) social-inbox` : "social-inbox";
  }, [unreadCount]);

  useEffect(() => {
    function handleShortcut(event: KeyboardEvent) {
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
      ) return;
      if (event.key === "/") {
        event.preventDefault();
        searchInputRef.current?.focus();
        return;
      }
      if (selectedConversationKey) return;
      if (filtered.length === 0) return;
      const currentIndex = filtered.findIndex(
        (message) => `${message.platform}-${message.id}` === selectedMessageKey,
      );
      if (event.key === "j" || event.key === "k") {
        event.preventDefault();
        const nextIndex = event.key === "j"
          ? Math.min(currentIndex < 0 ? 0 : currentIndex + 1, filtered.length - 1)
          : Math.max(currentIndex < 0 ? filtered.length - 1 : currentIndex - 1, 0);
        const message = filtered[nextIndex];
        const key = `${message.platform}-${message.id}`;
        setSelectedMessageKey(key);
        messageElements.current.get(key)?.scrollIntoView({ block: "nearest" });
        return;
      }
      if (currentIndex < 0) return;
      const message = filtered[currentIndex];
      const key = `${message.platform}-${message.id}`;
      if (event.key === "r") {
        setReplyOpen((current) => ({ ...current, [key]: true }));
      } else if (event.key === "e") {
        void updateMessageState(message, message.isDone ? "undone" : "done");
      }
    }
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [filtered, selectedConversationKey, selectedMessageKey, updateMessageState]);

  if (status === "loading") {
    return (
      <main className="h-[calc(100dvh-108px-env(safe-area-inset-bottom))] overflow-y-auto overscroll-contain bg-[var(--background)] pb-16 text-[var(--foreground)] sm:pb-0">
        <div className="grid min-h-[50vh] place-items-center text-sm text-slate-500">Loading...</div>
      </main>
    );
  }

  if (!session) {
    return (
      <main className="h-[calc(100dvh-108px-env(safe-area-inset-bottom))] overflow-y-auto overscroll-contain bg-[var(--background)] px-4 pb-16 text-[var(--foreground)] sm:pb-0">
        <div className="grid min-h-[70vh] place-items-center">
          <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h1 className="text-2xl font-bold text-slate-950">Sign in to Social Inbox</h1>
            <p className="mt-2 text-sm text-slate-600">Sign in to view your conversations and comments.</p>
            <div className="mt-5">
              <AuthButtons />
            </div>
            <nav className="mt-6 flex gap-4 text-sm text-slate-500">
              <Link href="/privacy" className="hover:text-slate-900">Privacy Policy</Link>
              <Link href="/terms" className="hover:text-slate-900">Terms of Service</Link>
              <Link href="/data-deletion" className="hover:text-slate-900">Data Deletion</Link>
            </nav>
          </section>
        </div>
      </main>
    );
  }

  return (
    <main className="inbox-route-shell inbox-screen flex h-full min-h-0 flex-col overflow-hidden bg-[var(--background)] text-[var(--foreground)]">
      <div className="mx-auto flex h-full min-h-0 w-full max-w-[1600px] flex-1 flex-col px-2 py-1 sm:px-3 sm:py-2">
        <div className="mb-1 flex min-w-0 shrink-0 items-center justify-between gap-2">
          <div className="flex min-w-0 items-baseline gap-2">
            <h1 className="shrink-0 text-xl font-bold text-[var(--foreground)]">
              Inbox{unreadCount > 0 && <span className="ml-1.5 text-sm font-semibold text-[var(--muted)]">({unreadCount})</span>}
            </h1>
            <span className="truncate text-[11px] text-[var(--muted)]">
              Last updated {lastSyncedAt ? new Date(lastSyncedAt).toLocaleString() : "—"}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1 overflow-visible">
            <button
              type="button"
              onClick={() => {
                setDraftFilters({
                  platform: platformFilter,
                  type: typeFilter,
                  read: readFilter,
                  status: statusFilter,
                  date: dateFilter,
                  sort: sortOrder,
                });
                setSidebarOpen(true);
              }}
              aria-label={`Open filters${activeFilterCount ? `, ${activeFilterCount} active` : ""}`}
              aria-expanded={sidebarOpen}
              className="relative inline-flex h-9 shrink-0 items-center justify-center gap-1.5 overflow-visible rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-semibold text-[var(--foreground)] md:hidden"
            >
              <Filter className="h-4 w-4" aria-hidden="true" />
              <span>Filters</span>
              {activeFilterCount > 0 && (
                <span className="absolute -right-1 -top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-emerald-700 px-1 text-[10px] font-bold text-white ring-2 ring-[var(--surface)]">
                  {activeFilterCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => void loadInbox(true)}
              disabled={loading || gmailCooldownSeconds > 0}
              className="relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--foreground)] disabled:cursor-not-allowed disabled:opacity-60"
              aria-label={gmailCooldownSeconds > 0
                ? `Refresh, Gmail available in ${gmailCooldownSeconds} seconds`
                : "Refresh"}
              title={gmailCooldownSeconds > 0
                ? `Refresh, Gmail available in ${gmailCooldownSeconds} seconds`
                : "Refresh"}
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
              {gmailCooldownSeconds > 0 && (
                <span className="absolute -right-2 -top-1 rounded-full bg-[var(--surface-muted)] px-1 text-[9px] font-semibold leading-4 text-[var(--foreground)]">
                  {gmailCooldownSeconds}s
                </span>
              )}
            </button>
          </div>
        </div>
        {needsFacebookPage && !hideNoPageCard && (
          <section className="status-banner status-banner-info mb-3 rounded-xl p-4" aria-labelledby="no-facebook-page-title">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 id="no-facebook-page-title" className="font-semibold">No Facebook Page found</h2>
                <p className="mt-1 text-sm">
                  Social Inbox reads messages sent to Facebook Pages and linked Instagram Professional accounts, not personal profiles. To use Facebook and Instagram, you need a Page where you are an admin.
                </p>
                <p className="mt-2 text-xs">YouTube, Gmail and TikTok do not need a Page.</p>
              </div>
              <button
                type="button"
                onClick={() => setHideNoPageCard(true)}
                className="shrink-0 rounded-md border border-current px-2.5 py-1.5 text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
              >
                Hide for now
              </button>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <a
                href="https://www.facebook.com/pages/create"
                target="_blank"
                rel="noreferrer"
                className="rounded-md border border-current px-3 py-2 text-xs font-semibold underline underline-offset-2"
              >
                How to create a Page
              </a>
              <Link
                href="/api/connect/facebook"
                className="rounded-md bg-blue-700 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
              >
                I created one, reconnect Facebook
              </Link>
            </div>
          </section>
        )}
        {showConnectionChecklist && (
          <section className="status-banner status-banner-info mb-3 rounded-xl p-3" aria-labelledby="connect-checklist-title">
            <h2 id="connect-checklist-title" className="text-sm font-semibold">Connect your accounts</h2>
            <ul className="mt-2 grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-5">
              {([
                ["youtube", "YouTube"],
                ["facebook", "Facebook Page"],
                ["instagram", "Instagram"],
                ["tiktok", "TikTok"],
                ["gmail", "Gmail"],
              ] as const).map(([platform, label]) => {
                const connectionStatus = data?.platformStatuses?.[platform]?.status ??
                  (data?.connected.includes(platform) ? "connected" : "not_connected");
                const checklistStatus = connectionStatus === "connected"
                  ? { label: "Connected", className: "connected" }
                  : connectionStatus === "no_page"
                    ? { label: "Needs a Page", className: "needs-page" }
                    : connectionStatus === "not_connected"
                      ? { label: "Not connected", className: "not-connected" }
                      : { label: "Error", className: "error" };
                return (
                  <li key={platform} className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2">
                    <span className="font-medium">{label}</span>
                    <span className={`connection-checklist-status connection-checklist-status--${checklistStatus.className}`}>
                      {checklistStatus.label}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
        {gmailQuotaDetails && (
          <div
            role="status"
            className="status-banner status-banner-warning mb-2 rounded-lg px-3 py-2 text-sm"
          >
            <p>Gmail is busy. Showing saved mail. Try again in a minute.</p>
            <ErrorDetails message={gmailQuotaDetails} />
          </div>
        )}
        {data?.fallbacks && Object.entries(data.fallbacks).map(([platform, fallback]) => {
          if (
            !fallback ||
            (platform === "gmail" && gmailQuotaDetails) ||
            visibleErrors.some((error) => error.platform === platform && !error.noticeId)
          ) return null;
          return (
            <div
              key={`fallback-${platform}`}
              role="status"
              className="status-banner status-banner-warning mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs"
            >
              <div className="min-w-0">
                <strong className="capitalize">{platform}</strong>:{" "}
                <NoticeInfo
                  noticeId={fallback.lastSyncedAt ? "saved-inbox-fallback" : "no-saved-inbox-data"}
                  message={fallback.lastSyncedAt
                    ? `Showing saved data from ${new Date(fallback.lastSyncedAt).toLocaleString()}.`
                    : undefined}
                />{" "}
                Live refresh failed.
                <ErrorDetails message={fallback.reason} />
              </div>
              <button
                type="button"
                onClick={() => void loadInbox(true)}
                disabled={loading}
                className="shrink-0 rounded-md border border-amber-400 bg-white px-2.5 py-1.5 font-semibold disabled:opacity-50"
              >
                {loading ? "Refreshing..." : "Refresh now"}
              </button>
            </div>
          );
        })}
        {visibleErrors.map((error, index) => {
          const key = `${error.platform}-${error.kind || "error"}-${index}`;
          const isWarningNotice = error.kind === "notice" && !error.reconnect;
          const fallback = data?.fallbacks?.[error.platform];
          const savedDataNote = fallback ? " Saved inbox data is shown." : "";
          if (error.noticeId) {
            return (
              <div key={key} role="status" className="mb-2">
                <NoticeInfo noticeId={error.noticeId} />
              </div>
            );
          }
          return (
            <div
              key={key}
              role="alert"
              className={`status-banner mb-3 flex items-start gap-2 rounded-lg ${
                isWarningNotice ? "status-banner-warning px-3 py-2 text-sm" : "status-banner-error px-3 py-2 text-sm"
              }`}
            >
              {!isWarningNotice && (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              <div className="min-w-0">
                <strong className="capitalize">{error.platform}:</strong>{" "}
                {error.reconnect
                  ? error.code === 190
                    ? `Your connection expired. Reconnect to continue.${savedDataNote}`
                    : `Social Inbox could not load ${error.platform}. Check access or reconnect and try again.${savedDataNote}`
                  : error.kind === "notice"
                    ? `Some ${error.platform} data could not be loaded.${savedDataNote}`
                    : `Social Inbox could not load ${error.platform}. Please try again.${savedDataNote}`}
                {error.reconnect && (
                  <Link
                    href={
                      error.platform === "youtube"
                        ? "/api/connect/google"
                        : error.platform === "gmail"
                          ? "/api/connect/google?platform=gmail"
                          : "/api/connect/facebook"
                    }
                    className="ml-2 inline-flex rounded-md border border-current px-2 py-1 font-semibold underline underline-offset-2"
                  >
                    Reconnect {error.platform === "gmail" ? "Gmail" : error.platform}
                  </Link>
                )}
                <ErrorDetails message={fallback
                  ? `${error.message}\n\nSaved data fallback: ${fallback.reason}`
                  : error.message}
                />
              </div>
            </div>
          );
        })}
        {(data?.stateError || stateActionError) && (
          <div role="alert" className="status-banner status-banner-error mb-3 rounded-lg px-3 py-2 text-sm">
            <p>Could not update inbox status. Please try again.</p>
            <ErrorDetails message={stateActionError || data?.stateError || ""} />
          </div>
        )}

        {cacheError && (
          <div role="status" className="status-banner status-banner-warning mx-4 mb-2 break-words rounded-lg px-3 py-2 text-xs sm:mx-0">
            <p>Device cache unavailable.</p>
            <ErrorDetails message={cacheError} />
          </div>
        )}

        <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-3 md:grid-cols-[240px_minmax(0,1fr)]">
          <aside className="hidden h-full min-h-0 overflow-y-auto overscroll-contain md:block">
            <FilterPanel
              sections={inboxFilterSections}
              date={filterPanelDate}
              sort={filterPanelSort}
              defaultLabel={filterDefaultLabel}
              onSaveAsDefault={() => void filterDefaults.saveDefault(draftFilters)}
              onResetToDefault={resetToDefault}
              savingDefault={filterDefaults.saving}
              defaultError={filterDefaults.error}
            />
          </aside>

          <section className="flex min-h-0 min-w-0 flex-col">
            {platformFilter === "tiktok" && (
              <div className="mb-3"><NoticeInfo noticeId="tiktok-comments-unavailable" /></div>
            )}
            {!loading && platformFilter === "all" && connectedInboxPlatforms.length === 0 && allMessages.length === 0 ? (
              <div className="app-card flex flex-col items-center justify-center gap-3 px-5 py-10 text-center">
                <p className="text-sm font-semibold">Nothing to show yet. Connect an account to see messages.</p>
                <Link
                  href="/profile#profile-connections"
                  className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
                >
                  Connect accounts
                </Link>
              </div>
            ) : typeFilter === "dm" ? (
              <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-3 md:grid-cols-[minmax(280px,380px)_minmax(0,1fr)]">
                <section
                  className={`flex min-h-0 min-w-0 flex-col gap-3 md:rounded-xl md:border md:border-slate-200 md:bg-[var(--surface)] md:p-3 ${
                    activeConversation ? "hidden md:flex" : ""
                  }`}
                >
                  <label className="relative block shrink-0">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      ref={searchInputRef}
                      type="search"
                      value={searchQuery}
                      onChange={(event) => setSearchQuery(event.target.value)}
                      placeholder={platformFilter === "gmail" ? "Search sender, subject or snippet..." : "Search conversations..."}
                      aria-label={platformFilter === "gmail" ? "Search Gmail sender, subject or snippet" : "Search conversations"}
                      className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-slate-400"
                    />
                  </label>
                  <div
                    ref={inboxListRef}
                    className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[calc(16px+env(safe-area-inset-bottom))] md:pb-0"
                  >
                    {loading && allMessages.length === 0 && (
                      <div className="space-y-3" aria-label="Loading conversations">
                        {[1, 2, 3].map((item) => (
                          <div key={item} className="h-16 animate-pulse rounded-xl bg-slate-100" />
                        ))}
                      </div>
                    )}
                    {unreadConversations.length > 0 && (
                      <p className="bg-[var(--surface)] px-2 py-1 text-[11px] font-bold uppercase tracking-wide text-[var(--muted)]">
                        Unread
                      </p>
                    )}
                    {unreadConversations.map(renderConversationRow)}
                    {readConversations.length > 0 && (
                      <p className="bg-[var(--surface)] px-2 py-1 text-[11px] font-bold uppercase tracking-wide text-[var(--muted)]">
                        Earlier
                      </p>
                    )}
                    {readConversations.map(renderConversationRow)}
                    {!loading && filteredConversations.length === 0 && (
                      <div className="rounded-xl border border-dashed border-slate-300 px-4 py-10 text-center">
                        <p className="text-sm font-semibold text-slate-700">{emptyStateTitle}</p>
                        <p className="mt-1 text-sm text-slate-500">
                          {noItemsForSelectedType
                            ? "Try another message type or platform filter."
                            : hasSuccessfulPlatform
                              ? "Try another filter or connect a messaging account."
                              : ""}
                        </p>
                        <Link href="/profile#profile-connections" className="mt-3 inline-flex text-xs font-semibold text-blue-700 hover:underline">
                          Manage connections
                        </Link>
                      </div>
                    )}
                  </div>
                </section>
                {activeConversation ? renderConversationDetail(activeConversation) : (
                  <div className="hidden min-h-[560px] place-items-center rounded-xl border border-slate-200 bg-white text-sm text-slate-500 md:grid">
                    Choose a conversation to open it.
                  </div>
                )}
              </div>
            ) : activeConversation ? (
              renderConversationDetail(activeConversation)
            ) : (
              <>
            <div className="mb-3 grid shrink-0 grid-cols-3 gap-3">
              <Stat label="Today" value={todayCount} />
              <Stat label="Unread" value={unreadCount} />
              <Stat label="Replied" value={repliedCount} />
            </div>
            <label className="relative mb-3 block shrink-0">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder={platformFilter === "gmail" ? "Search sender, subject or snippet..." : "Search by name or message..."}
                aria-label={platformFilter === "gmail" ? "Search Gmail sender, subject or snippet" : "Search inbox by name or message"}
                className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-slate-400"
              />
            </label>
            <div className="mb-4 flex shrink-0 items-center justify-between">
              <h2 className="text-sm font-semibold text-[var(--foreground)]">
                Messages <span className="ml-1 text-xs font-normal text-[var(--muted)]">{filtered.length + filteredConversations.length}</span>
              </h2>
            </div>
            <div
              ref={inboxListRef}
              className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[calc(16px+env(safe-area-inset-bottom))] md:pb-0"
            >
              {loading && allMessages.length === 0 && (
                <div className="space-y-3" aria-label="Loading inbox">
                  {[1, 2, 3].map((item) => (
                    <div key={item} className="animate-pulse rounded-xl border border-slate-200 bg-white p-3">
                      <div className="flex gap-3">
                        <div className="h-10 w-10 rounded-full bg-slate-100" />
                        <div className="flex-1 space-y-3 pt-1">
                          <div className="h-4 w-1/3 rounded bg-slate-100" />
                          <div className="h-4 w-4/5 rounded bg-slate-100" />
                          <div className="h-10 rounded bg-slate-100" />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <div style={{ height: rowVirtualizer.getTotalSize(), width: "100%", position: "relative" }}>
              {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                const row = rows[virtualRow.index];
                const virtualStyle = {
                  position: "absolute" as const,
                  top: 0,
                  left: 0,
                  width: "100%",
                  transform: `translateY(${virtualRow.start}px)`,
                };
                if (row.kind === "heading") {
                  return (
                    <div
                      key={row.key}
                      ref={rowVirtualizer.measureElement}
                      data-index={virtualRow.index}
                      className="pb-4"
                      style={virtualStyle}
                    >
                      <h3 className="flex items-center gap-2 pt-3 text-xs font-bold uppercase tracking-wide text-slate-500 first:pt-0">
                        {row.label}
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold normal-case tracking-normal text-slate-600">
                          {row.count}
                        </span>
                        <span className="h-px flex-1 bg-slate-200" />
                      </h3>
                    </div>
                  );
                }
                if (row.kind === "group-heading") {
                  return (
                    <div
                      key={row.key}
                      ref={rowVirtualizer.measureElement}
                      data-index={virtualRow.index}
                      className="pb-2"
                      style={virtualStyle}
                    >
                      <p className="border-b border-[var(--border)] pb-1 text-[11px] font-bold uppercase tracking-wide text-[var(--muted)]">
                        {row.label}
                      </p>
                    </div>
                  );
                }
                if (row.kind === "conversation") {
                  const conversation = row.conversation;
                  return (
                    <div
                      key={row.key}
                      ref={rowVirtualizer.measureElement}
                      data-index={virtualRow.index}
                      className="pb-4"
                      style={virtualStyle}
                    >
                      {renderConversationRow(conversation)}
                    </div>
                  );
                }

                const message = row.message;
                const unread = isUnreadMessage(message);
                return (
                <div
                  key={row.key}
                  ref={rowVirtualizer.measureElement}
                  data-index={virtualRow.index}
                  className="pb-4"
                  style={virtualStyle}
                >
                <article
                  ref={(element) => {
                    const key = `${message.platform}-${message.id}`;
                    if (element) messageElements.current.set(key, element);
                    else messageElements.current.delete(key);
                  }}
                  onClick={() => void markAsRead(message)}
                  className={`${message.type === "comment" ? "border-b border-[var(--border)] px-2 py-1" : "rounded-xl border bg-[var(--surface)] p-2.5 shadow-sm"} ${selectedMessageKey === `${message.platform}-${message.id}` ? "ring-2 ring-blue-400" : ""}`}
                >
                  <div className="flex min-w-0 gap-2">
                    {unread && <span className="mt-3 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-600" aria-label="Unread" />}
                    <Avatar
                      name={message.senderName}
                      src={message.senderPhoto}
                      className={message.type === "comment" ? "h-8 w-8 shrink-0 text-[10px]" : undefined}
                    />
                    <div className="min-w-0 flex-1">
                      {message.type === "comment" ? (
                        <>
                          <div className="flex min-w-0 items-center gap-1.5">
                            <p className="min-w-0 flex-1 truncate text-sm font-semibold text-[var(--foreground)]">{message.senderName}</p>
                            <PlatformIcon platform={message.platform} className="h-3.5 w-3.5 shrink-0" />
                            <span title="Comment" aria-label="Comment" className="inline-flex shrink-0 text-[var(--muted)]">
                              <MessageCircle className="h-3.5 w-3.5" />
                            </span>
                            <time className="shrink-0 text-[10px] text-[var(--muted)]">
                              {message.time
                                ? new Date(message.time).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
                                : ""}
                            </time>
                            <DropdownMenu
                              label="More comment actions"
                              closeKey={`${platformFilter}:${typeFilter}:${readFilter}:${statusFilter}:${dateFilter}:${sortOrder}`}
                              triggerClassName="h-7 w-7"
                            >
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => void updateMessageState(message, message.isStarred ? "unstar" : "star")}
                                className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs hover:bg-[var(--surface-muted)]"
                              >
                                <Star className="h-3.5 w-3.5" fill={message.isStarred ? "currentColor" : "none"} />
                                {message.isStarred ? "Remove star" : "Star comment"}
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => void updateMessageState(message, message.isDone ? "undone" : "done")}
                                className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs hover:bg-[var(--surface-muted)]"
                              >
                                <Archive className="h-3.5 w-3.5" />
                                {message.isDone ? "Move to inbox" : "Mark done"}
                              </button>
                              {message.link && (
                                <a
                                  role="menuitem"
                                  href={message.link}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="flex items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs hover:bg-[var(--surface-muted)]"
                                >
                                  <ExternalLink className="h-3.5 w-3.5" /> Open original post
                                </a>
                              )}
                              <button
                                type="button"
                                role="menuitem"
                                onClick={async () => {
                                  try {
                                    await navigator.clipboard.writeText(message.text);
                                    setReplyStatus((current) => ({ ...current, [`${message.platform}-${message.id}`]: "Text copied." }));
                                  } catch {
                                    setStateActionError("Could not copy text. Check browser clipboard permissions.");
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
                                  onClick={() => void performMessageAction(message, "like")}
                                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs hover:bg-[var(--surface-muted)]"
                                >
                                  <Heart className="h-3.5 w-3.5" /> Like comment
                                </button>
                              )}
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => void performMessageAction(message, "hide")}
                                className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs hover:bg-[var(--surface-muted)]"
                              >
                                <EyeOff className="h-3.5 w-3.5" /> Hide comment
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => void performMessageAction(message, "delete")}
                                className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs text-rose-700 hover:bg-rose-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" /> Delete comment
                              </button>
                            </DropdownMenu>
                          </div>
                          <p className={`whitespace-pre-wrap break-words text-[13px] leading-4 text-[var(--foreground)] ${expandedText[`${message.platform}-${message.id}`] ? "" : "line-clamp-2"}`}>
                            {message.text}
                          </p>
                          <div className="flex min-h-5 items-center gap-3 pt-0.5">
                            <button
                              type="button"
                              onClick={() => {
                                const key = `${message.platform}-${message.id}`;
                                setReplyOpen((current) => ({ ...current, [key]: !current[key] }));
                              }}
                              className="text-[11px] font-semibold text-[var(--muted)] hover:text-[var(--foreground)]"
                            >
                              {replyOpen[`${message.platform}-${message.id}`] ? "Close reply" : "Reply"}
                            </button>
                            {message.postId && (
                              <Link
                                href={`/?post=${encodeURIComponent(message.postId)}&platform=${encodeURIComponent(message.platform)}`}
                                onClick={(event) => event.stopPropagation()}
                                className="text-[11px] font-semibold text-[var(--muted)] hover:text-[var(--foreground)]"
                              >
                                Open post
                              </Link>
                            )}
                            {message.text.length > 120 && (
                              <button
                                type="button"
                                className="text-[11px] font-semibold text-[var(--muted)] hover:text-[var(--foreground)]"
                                onClick={() => {
                                  const key = `${message.platform}-${message.id}`;
                                  setExpandedText((current) => ({ ...current, [key]: !current[key] }));
                                }}
                              >
                                {expandedText[`${message.platform}-${message.id}`] ? "less" : "more"}
                              </button>
                            )}
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="flex min-w-0 items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2">
                              <p className="truncate font-semibold text-[var(--foreground)]">{message.senderName}</p>
                              <PlatformIcon platform={message.platform} />
                              <span className="flex shrink-0 items-center gap-1 text-[11px] text-[var(--muted)]">
                                <Send className="h-3 w-3" /> DM
                              </span>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              <time className="text-[11px] text-[var(--muted)]">{message.time ? new Date(message.time).toLocaleString() : ""}</time>
                              <button
                                type="button"
                                aria-label={message.isStarred ? "Remove star" : "Star"}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  void updateMessageState(message, message.isStarred ? "unstar" : "star");
                                }}
                                className={`rounded p-1 ${message.isStarred ? "text-amber-500" : "text-[var(--muted)] hover:text-amber-500"}`}
                              >
                                <Star className="h-4 w-4" fill={message.isStarred ? "currentColor" : "none"} />
                              </button>
                              <button
                                type="button"
                                aria-label={message.isDone ? "Move to inbox" : "Mark done"}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  void updateMessageState(message, message.isDone ? "undone" : "done");
                                }}
                                className="rounded p-1 text-[var(--muted)] hover:text-[var(--foreground)]"
                              >
                                <Archive className="h-4 w-4" />
                              </button>
                            </div>
                          </div>
                          <p className={`mt-1 whitespace-pre-wrap break-words text-sm leading-5 text-[var(--foreground)] ${expandedText[`${message.platform}-${message.id}`] ? "" : "line-clamp-2"}`}>{message.text}</p>
                          {message.text.length > 120 && (
                            <button
                              type="button"
                              className="mt-0.5 text-xs font-semibold text-[var(--muted)] hover:text-[var(--foreground)]"
                              onClick={() => {
                                const key = `${message.platform}-${message.id}`;
                                setExpandedText((current) => ({ ...current, [key]: !current[key] }));
                              }}
                            >
                              {expandedText[`${message.platform}-${message.id}`] ? "less" : "more"}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              const key = `${message.platform}-${message.id}`;
                              setReplyOpen((current) => ({ ...current, [key]: !current[key] }));
                            }}
                            className="mt-1 block text-xs font-semibold text-[var(--muted)] hover:text-[var(--foreground)]"
                          >
                            {replyOpen[`${message.platform}-${message.id}`] ? "Close reply" : "Reply"}
                          </button>
                        </>
                      )}
                      {(message.replies?.length ?? 0) > 0 && (
                        <div className="mt-1">
                          <button
                            type="button"
                            aria-expanded={Boolean(openReplies[`${message.platform}-${message.id}`])}
                            onClick={() => {
                              const key = `${message.platform}-${message.id}`;
                              setOpenReplies((current) => ({ ...current, [key]: !current[key] }));
                            }}
                            className="inline-flex items-center gap-1 text-sm font-semibold text-slate-600 hover:text-slate-950"
                          >
                            <ChevronDown className={`h-4 w-4 transition-transform ${openReplies[`${message.platform}-${message.id}`] ? "rotate-180" : ""}`} />
                            View {message.replies?.length} {message.replies?.length === 1 ? "reply" : "replies"}
                          </button>
                          {openReplies[`${message.platform}-${message.id}`] && (
                            <div className="mt-2 space-y-2 border-l-2 border-slate-100 pl-3">
                              {message.replies?.map((reply) => (
                                <div key={reply.id} className="flex gap-2.5">
                                  <Avatar name={reply.senderName} src={reply.senderPhoto} className="h-7 w-7 text-[10px]" />
                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="text-sm font-semibold text-slate-800">{reply.senderName}</span>
                                      {reply.isMe && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">You</span>}
                                    </div>
                                    <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-700">{reply.text}</p>
                                    <time className="mt-1 block text-xs text-slate-400">{reply.time ? new Date(reply.time).toLocaleString() : ""}</time>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                      {replyOpen[`${message.platform}-${message.id}`] && (
                        <div className="mt-2 space-y-2">
                          {savedReplies.length > 0 && (
                            <select
                              aria-label="Choose a saved reply"
                              defaultValue=""
                              onChange={(event) => {
                                const template = savedReplies.find((item) => item.id === event.target.value);
                                if (!template) return;
                                const key = `${message.platform}-${message.id}`;
                                setReplyText((current) => ({ ...current, [key]: template.text }));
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
                          <form
                            className="flex flex-wrap items-start gap-2"
                            onSubmit={(event) => {
                              event.preventDefault();
                              void sendReply(message);
                            }}
                          >
                            <AiReplySuggestions
                              platform={message.platform}
                              kind={message.type === "comment" ? "comment" : "dm"}
                              threadId={message.postId || `${message.platform}:${message.id}`}
                              lastMessageId={message.replies?.[message.replies.length - 1]?.id || message.id}
                              messages={[
                                {
                                  role: message.senderName === "You" ? "me" : "them",
                                  text: message.text,
                                  time: message.time,
                                },
                                ...(message.replies ?? []).map((reply) => ({
                                  role: reply.isMe ? "me" as const : "them" as const,
                                  text: reply.text,
                                  time: reply.time,
                                })),
                              ]}
                              value={replyText[`${message.platform}-${message.id}`] ?? ""}
                              onApply={(text) => {
                                const key = `${message.platform}-${message.id}`;
                                setReplyText((current) => ({ ...current, [key]: text }));
                                setReplyStatus((current) => ({ ...current, [key]: "" }));
                              }}
                            >
                              <textarea
                                autoFocus
                                value={replyText[`${message.platform}-${message.id}`] ?? ""}
                                rows={1}
                                onChange={(event) => {
                                  const key = `${message.platform}-${message.id}`;
                                  setReplyText((current) => ({ ...current, [key]: event.target.value }));
                                  setReplyStatus((current) => ({ ...current, [key]: "" }));
                                }}
                                placeholder={`Reply on ${message.platform}...`}
                                style={{ minHeight: "calc(1.4em + 12px)", maxHeight: "calc(6 * 1.4em + 12px)" }}
                                className="min-h-0 min-w-0 flex-1 resize-none border-0 bg-transparent px-0 py-1.5 text-sm leading-[1.4] text-[var(--foreground)] outline-none placeholder:text-[var(--muted)]"
                              />
                            </AiReplySuggestions>
                            <button
                              type="submit"
                              disabled={replying[`${message.platform}-${message.id}`] || !replyText[`${message.platform}-${message.id}`]?.trim()}
                              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-slate-950 px-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              <Send className="h-4 w-4" />
                              Send
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const key = `${message.platform}-${message.id}`;
                                setReplyOpen((current) => ({ ...current, [key]: false }));
                                setReplyText((current) => ({ ...current, [key]: "" }));
                              }}
                              className="h-9 rounded-lg border border-slate-200 px-3 text-sm font-medium text-slate-600"
                            >
                              Cancel
                            </button>
                          </form>
                          <form
                            className="flex gap-2"
                            onSubmit={(event) => {
                              event.preventDefault();
                              void saveReplyTemplate();
                            }}
                          >
                            <input
                              value={newSavedReply}
                              maxLength={500}
                              onChange={(event) => setNewSavedReply(event.target.value)}
                              placeholder="Save this text as a template..."
                              className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none placeholder:text-slate-400 focus:border-slate-400"
                            />
                            <button type="submit" disabled={!newSavedReply.trim()} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 disabled:opacity-40">Save reply</button>
                          </form>
                          {(savedReplyError || data?.stateError) && (
                            <div role="alert" className="status-banner status-banner-error rounded-lg px-2 py-1 text-xs">
                              <p>{savedReplyError ? "Could not save this reply." : "Could not update inbox status."}</p>
                              <ErrorDetails message={savedReplyError || data?.stateError || ""} />
                            </div>
                          )}
                        </div>
                      )}
                              {replyStatus[`${message.platform}-${message.id}`] && (
                                ["Reply sent.", "Text copied.", "Comment liked."].includes(replyStatus[`${message.platform}-${message.id}`]) ? (
                                  <p role="status" className="mt-2 text-xs text-emerald-700">
                                    {replyStatus[`${message.platform}-${message.id}`]}
                                  </p>
                                ) : (
                                  <div role="alert" className="status-banner status-banner-error mt-2 rounded-lg px-2 py-1 text-xs">
                                    <p>Could not send the reply. Please try again.</p>
                                    <ErrorDetails message={replyStatus[`${message.platform}-${message.id}`]} />
                                  </div>
                                )
                      )}
                    </div>
                  </div>
                </article>
                </div>
                );
              })}
              </div>

              {!loading && rows.length === 0 && (
                <div className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-12 text-center">
                  <MessageCircle className="mx-auto h-8 w-8 text-slate-400" />
                  <p className="mt-3 text-sm font-semibold text-slate-700">{emptyStateTitle}</p>
                  <p className="mt-1 text-sm text-slate-500">
                    {noItemsForSelectedType
                      ? "Try another message type or platform filter."
                      : hasSuccessfulPlatform
                        ? "Try another filter or connect an account with posts."
                        : ""}
                  </p>
                  <Link href="/profile#profile-connections" className="mt-3 inline-flex text-xs font-semibold text-blue-700 hover:underline">
                    Manage connections
                  </Link>
                </div>
              )}
              {nextCursor && (
                <div className="py-3 text-center">
                  <button
                    type="button"
                    onClick={() => void loadInbox(false, nextCursor)}
                    disabled={loadingMore}
                    className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50"
                  >
                    {loadingMore ? "Loading..." : "Load more"}
                  </button>
                </div>
              )}
            </div>
            <p className="mt-4 text-center text-[11px] text-slate-400">
              Shortcuts: / search · j/k navigate · r reply · e mark done
            </p>
              </>
            )}
          </section>
        </div>
      </div>
      {sidebarOpen && (
        <>
          <button
            type="button"
            aria-label="Close filters"
            onClick={() => setSidebarOpen(false)}
            className="fixed inset-0 z-50 bg-slate-950/40 md:hidden"
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Inbox filters"
            className="filter-drawer fixed left-0 top-[52px] bottom-[calc(56px+env(safe-area-inset-bottom))] z-[60] w-[min(86vw,340px)] overflow-y-auto bg-[var(--background)] p-3 shadow-2xl md:hidden"
          >
            <FilterPanel
              sections={inboxFilterSections}
              date={filterPanelDate}
              sort={filterPanelSort}
              defaultLabel={filterDefaultLabel}
              onClose={() => setSidebarOpen(false)}
              onSaveAsDefault={() => void filterDefaults.saveDefault(draftFilters)}
              onResetToDefault={resetToDefault}
              savingDefault={filterDefaults.saving}
              defaultError={filterDefaults.error}
            />
          </aside>
        </>
      )}
    </main>
  );
}

function formatFilterLabel(filter: string, title: string) {
  if (filter === "all") return title === "Type" ? "All types" : "All";
  if (filter === "dm") return "DMs";
  if (filter === "comment") return "Comments";
  if (filter === "youtube") return "YouTube";
  return filter.charAt(0).toLocaleUpperCase() + filter.slice(1);
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
      <p className="text-[11px] font-medium text-slate-500">{label}</p>
      <p className="text-lg font-semibold text-slate-900">{value}</p>
    </div>
  );
}
