import { after } from "next/server";
import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { GoogleReconnectRequiredError } from "@/lib/google-token";
import { markConnectedAccountExpired } from "@/lib/connected-accounts";
import { getAccounts } from "@/lib/platforms/accounts";
import { platforms } from "@/lib/platforms/index";
import { MetaGraphApiError } from "@/lib/platforms/meta-api-error";
import { FacebookNoPageError, hasFacebookPage } from "@/lib/platforms/facebook";
import {
  hasInstagramProfessionalAccount,
  InstagramPageRequiredError,
} from "@/lib/platforms/instagram";
import type {
  AccountContext,
  ConnectionStatus,
  InboxMessage,
  PlatformName,
} from "@/lib/platforms/types";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { fetchNotifications } from "@/lib/notifications";
import { getConversationKey } from "@/lib/platforms/conversation-key";
import { isCacheSchemaMissing } from "@/lib/app-settings";
import { getNoticeById, type NoticeId } from "@/lib/notices";
import {
  fetchGmailMessagesWithHistory,
  getGmailCooldown,
  GmailQuotaError,
} from "@/lib/platforms/gmail";
import {
  deleteCachedItems,
  readCacheSync,
  readCachedItems,
  writeCachedItems,
  writeCacheSync,
} from "@/lib/server-cache";

type PlatformError = {
  platform: PlatformName;
  message: string;
  details?: string;
  status?: number;
  code?: number;
  kind?: "notice";
  reconnect?: boolean;
  noticeId?: NoticeId;
};

type PlatformStatus = {
  status: ConnectionStatus;
  message?: string;
};

type PlatformFallback = {
  lastSyncedAt?: string;
  reason: string;
};

function latestSyncAt(times: string[]) {
  const parsed = times.map((time) => Date.parse(time)).filter(Number.isFinite);
  return parsed.length > 0 ? new Date(Math.max(...parsed)).toISOString() : undefined;
}

function oldestSyncAt(times: Array<string | undefined>) {
  const parsed = times
    .filter((time): time is string => Boolean(time))
    .map((time) => Date.parse(time))
    .filter(Number.isFinite);
  return parsed.length > 0 ? new Date(Math.min(...parsed)).toISOString() : undefined;
}

function simpleError(error: unknown) {
  if (error instanceof Error) return error.message;
  return "This account could not be loaded.";
}

async function fetchWithNotifications(
  userId: string,
  platform: PlatformName,
  fetchMessages: () => Promise<InboxMessage[]>,
) {
  const messages = await fetchMessages();
  try {
    await fetchNotifications(userId, messages);
  } catch (error) {
    console.error(`Could not save ${platform} notifications:`, error);
  }
  return messages;
}

const gmailSyncs = new Map<string, Promise<InboxMessage[]>>();
const gmailBusyNotice = "Gmail is busy. Showing saved mail. Try again in a minute.";

function parseGmailHistoryCursor(cursor: string | null) {
  if (!cursor) return {} as Record<string, string>;
  try {
    const parsed: unknown = JSON.parse(cursor);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {} as Record<string, string>;
    }
    return Object.fromEntries(
      Object.entries(parsed).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string",
      ),
    );
  } catch {
    return {} as Record<string, string>;
  }
}

function syncGmailInbox(
  userId: string,
  accounts: Awaited<ReturnType<typeof getAccounts>>,
  force = false,
) {
  const active = gmailSyncs.get(userId);
  if (active) return active;

  const sync = (async () => {
    const [syncRows, previousRows] = await Promise.all([
      readCacheSync(userId, "dms"),
      readCachedItems<InboxMessage>(userId, "dms", { platform: "gmail", limit: 1_000 }),
    ]);
    const gmailSync = syncRows.find((row) => row.platform === "gmail");
    if (
      !force &&
      gmailSync?.lastSyncedAt &&
      Date.now() - Date.parse(gmailSync.lastSyncedAt) < 5 * 60_000
    ) {
      return previousRows.map((row) => row.item.data);
    }

    const historyByAccount = parseGmailHistoryCursor(gmailSync?.cursor ?? null);
    const previousById = new Map(previousRows.map((row) => [row.item.id, row.item.data]));
    let syncedMessages: InboxMessage[] = [];
    for (const account of accounts) {
      const result = await fetchGmailMessagesWithHistory(
        account,
        historyByAccount[account.providerAccountId] ?? null,
      );
      try {
        await fetchNotifications(userId, result.messages);
      } catch (error) {
        console.error("Could not save Gmail notifications:", error);
      }

      const currentMessages = result.messages.map((message) => {
        const previous = previousById.get(message.id);
        return previous &&
          previous.gmailHistoryId === message.gmailHistoryId &&
          previous.replies
          ? { ...message, replies: previous.replies }
          : message;
      });
      syncedMessages = [...syncedMessages, ...currentMessages];
      let removedIds = result.removedThreadIds.map(
        (threadId) => `${account.providerAccountId}:${threadId}`,
      );
      if (removedIds.length > 0) {
        const { data: completedThreads, error } = await getSupabaseAdmin()
          .from("inbox_message_state")
          .select("message_id,is_done")
          .eq("user_id", userId)
          .eq("platform", "gmail")
          .in("message_id", removedIds);
        if (error) throw new Error(`Could not load Gmail done status. (${error.message})`);
        const doneIds = new Set(
          (completedThreads ?? [])
            .filter((state) => state.is_done)
            .map((state) => state.message_id),
        );
        removedIds = removedIds.filter((id) => !doneIds.has(id));
      }
      await Promise.all([
        writeCachedItems(
          userId,
          "gmail",
          "dms",
          currentMessages.map((message) => ({
            id: message.id,
            sortTime: message.time,
            data: message,
          })),
        ),
        deleteCachedItems(
          userId,
          "gmail",
          "dms",
          removedIds,
        ),
      ]);
      if (result.historyId) historyByAccount[account.providerAccountId] = result.historyId;
      else delete historyByAccount[account.providerAccountId];
    }
    await writeCacheSync(
      userId,
      "gmail",
      "dms",
      Object.keys(historyByAccount).length > 0 ? JSON.stringify(historyByAccount) : null,
    );
    const updatedRows = await readCachedItems<InboxMessage>(
      userId,
      "dms",
      { platform: "gmail", limit: 1_000 },
    );
    return updatedRows.length > 0 || previousRows.length > 0
      ? updatedRows.map((row) => row.item.data)
      : syncedMessages;
  })();
  const shared = sync.finally(() => {
    if (gmailSyncs.get(userId) === shared) gmailSyncs.delete(userId);
  });
  gmailSyncs.set(userId, shared);
  return shared;
}

const jobs: Array<{
  platform: PlatformName;
  accountPlatform: "google" | "facebook" | "instagram" | "tiktok" | "gmail";
}> = [
  { platform: "youtube", accountPlatform: "google" },
  { platform: "facebook", accountPlatform: "facebook" },
  { platform: "instagram", accountPlatform: "instagram" },
  { platform: "tiktok", accountPlatform: "tiktok" },
  { platform: "gmail", accountPlatform: "gmail" },
];

function getAccountStatus(
  account: AccountContext | undefined,
  platform: PlatformName,
): PlatformStatus {
  if (!account?.accessToken) return { status: "not_connected" };
  if (
    account.metadata.tokenStatus === "expired" ||
    ((platform === "facebook" || platform === "instagram") &&
      account.expiresAt !== undefined &&
      account.expiresAt <= Math.floor(Date.now() / 1000)) ||
    (platform === "tiktok" &&
      typeof account.metadata.refreshTokenExpiresAt === "number" &&
      account.metadata.refreshTokenExpiresAt <= Math.floor(Date.now() / 1000)) ||
    (platform === "gmail" &&
      !account.refreshToken &&
      account.expiresAt !== undefined &&
      account.expiresAt <= Math.floor(Date.now() / 1000))
  ) {
    return {
      status: "token_expired",
      message: typeof account.metadata.tokenErrorMessage === "string"
        ? account.metadata.tokenErrorMessage
        : undefined,
    };
  }
  return { status: "connected" };
}

async function loadPlatformStatuses(userId: string): Promise<Record<PlatformName, PlatformStatus>> {
  const entries = await Promise.all(jobs.map(async ({ platform, accountPlatform }) => {
    try {
      const accounts = await getAccounts(userId, accountPlatform);
      const account = accounts[0];
      const status = getAccountStatus(account, platform);
      if (!account || status.status !== "connected" ||
        (platform !== "facebook" && platform !== "instagram")) {
        return [platform, status] as const;
      }

      try {
        const pageAvailable = platform === "facebook"
          ? await hasFacebookPage(account)
          : await hasInstagramProfessionalAccount(account);
        return [platform, pageAvailable ? status : { status: "no_page" }] as const;
      } catch (error) {
        if (await markExpiredToken(platform, account, error)) {
          return [platform, { status: "token_expired", message: simpleError(error) }] as const;
        }
        return [platform, {
          status: "unavailable",
          message: simpleError(error),
        } satisfies PlatformStatus] as const;
      }
    } catch (error) {
      return [platform, {
        status: "unavailable",
        message: simpleError(error),
      } satisfies PlatformStatus] as const;
    }
  }));
  const statuses = Object.fromEntries(entries) as Record<PlatformName, PlatformStatus>;
  if (statuses.facebook.status === "no_page") {
    statuses.instagram = { status: "no_page" };
  }
  return statuses;
}

async function markExpiredToken(
  platform: PlatformName,
  account: AccountContext,
  error: unknown,
) {
  let accountPlatform: "google" | "facebook" | "instagram" | "tiktok" | "gmail";
  if (error instanceof GoogleReconnectRequiredError && error.tokenExpired) {
    if (
      (platform === "youtube" && error.accountPlatform === "google") ||
      (platform === "gmail" && error.accountPlatform === "gmail")
    ) {
      accountPlatform = platform === "youtube" ? "google" : "gmail";
    } else {
      return false;
    }
  } else if (
    (platform === "facebook" || platform === "instagram") &&
    error instanceof MetaGraphApiError &&
    error.code === 190
  ) {
    accountPlatform = platform;
  } else {
    return false;
  }

  try {
    await markConnectedAccountExpired({
      userId: account.userId,
      platform: accountPlatform,
      providerAccountId: account.providerAccountId,
      message: error.message,
    });
  } catch (persistenceError) {
    console.error(`Could not persist expired ${platform} token status:`, persistenceError);
  }
  return true;
}

function isNoPageError(platform: PlatformName, error: unknown) {
  return (
    (platform === "facebook" && error instanceof FacebookNoPageError) ||
    (platform === "instagram" && error instanceof InstagramPageRequiredError)
  );
}

async function applyMessageStates(userId: string, messages: InboxMessage[]) {
  try {
    const { data: states, error } = await getSupabaseAdmin()
      .from("inbox_message_state")
      .select("platform,message_id,is_read,is_done,is_starred,is_replied")
      .eq("user_id", userId);
    if (error) throw error;

    const stateByMessage = new Map(
      (states ?? []).map((state) => [`${state.platform}:${state.message_id}`, state]),
    );
    for (const message of messages) {
      const state = stateByMessage.get(`${message.platform}:${message.id}`);
      message.isRead = message.platform === "gmail"
        ? Boolean(message.isRead)
        : state?.is_read ?? false;
      message.isDone = state?.is_done ?? false;
      message.isStarred = state?.is_starred ?? false;
      message.isReplied = state?.is_replied ?? false;
    }
    return undefined;
  } catch (error) {
    for (const message of messages) {
      if (message.platform !== "gmail") message.isRead = false;
      message.isDone = false;
      message.isStarred = false;
      message.isReplied = false;
    }
    return error instanceof Error
      ? `Read status is unavailable. Run the inbox state SQL migration. (${error.message})`
      : "Read status is unavailable. Run the inbox state SQL migration.";
  }
}

async function refreshInboxCache(userId: string, commentsOnly: boolean) {
  await Promise.all(jobs.map(async ({ platform, accountPlatform }) => {
    let accounts: Awaited<ReturnType<typeof getAccounts>>;
    try {
      accounts = await getAccounts(userId, accountPlatform);
    } catch (error) {
      console.error(`Background ${platform} inbox refresh failed:`, error);
      return;
    }
    if (accounts.length === 0) return;
    if (platform === "gmail") {
      if (commentsOnly) return;
      try {
        await syncGmailInbox(userId, accounts);
      } catch (error) {
        console.error("Background Gmail inbox refresh failed:", error);
        for (const account of accounts) await markExpiredToken("gmail", account, error);
      }
      return;
    }
    for (const account of accounts) {
      try {
        const adapter = platforms[platform];
        const comments = await fetchWithNotifications(
          userId,
          platform,
          () => adapter.fetchMessages(account),
        );
        const dms = !commentsOnly && adapter.fetchDirectMessages
          ? await fetchWithNotifications(
              userId,
              platform,
              () => adapter.fetchDirectMessages!(account),
            )
          : null;
        await Promise.all([
          writeCachedItems(
            userId,
            platform,
            "comments",
            comments.map((message) => ({
              id: message.id,
              parentId: message.postId,
              sortTime: message.time,
              data: message,
            })),
          ),
          dms
            ? writeCachedItems(
                userId,
                platform,
                "dms",
                dms.map((message) => ({ id: message.id, sortTime: message.time, data: message })),
              )
            : Promise.resolve(),
        ]);
      } catch (error) {
        console.error(`Background ${platform} inbox refresh failed:`, error);
        await markExpiredToken(platform, account, error);
        return;
      }
    }
    try {
      await writeCacheSync(userId, platform, "comments", null);
      if (!commentsOnly && platform !== "youtube") {
        await writeCacheSync(userId, platform, "dms", null);
      }
    } catch (error) {
      console.error(`Background ${platform} inbox cache sync failed:`, error);
    }
  }));
}

export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  const userId = session.user.id;
  const searchParams = new URL(request.url).searchParams;
  const commentsOnly = searchParams.get("type") === "comments";
  const dmsOnly = searchParams.get("type") === "dms";
  const summaryOnly = searchParams.get("summary") === "1";
  const postId = searchParams.get("postId");
  const postPlatformParam = searchParams.get("postPlatform");
  const requestedMessageId = searchParams.get("messageId");
  const messagePlatformParam = searchParams.get("messagePlatform");
  const messagePlatform = messagePlatformParam === "youtube" ||
    messagePlatformParam === "facebook" ||
    messagePlatformParam === "instagram" ||
    messagePlatformParam === "tiktok" ||
    messagePlatformParam === "gmail"
    ? messagePlatformParam
    : null;
  const postPlatform = postPlatformParam === "youtube" ||
    postPlatformParam === "facebook" ||
    postPlatformParam === "instagram"
    ? postPlatformParam
    : null;
  const requestedConversation = searchParams.get("conversation");
  if (postPlatformParam && !postPlatform) {
    return NextResponse.json({ error: "That post platform is not supported." }, { status: 400 });
  }
  if (messagePlatformParam && !messagePlatform) {
    return NextResponse.json({ error: "That message platform is not supported." }, { status: 400 });
  }
  if (
    requestedMessageId &&
    (!messagePlatform || requestedMessageId.length > 1_000)
  ) {
    return NextResponse.json({ error: "The message identifier is invalid." }, { status: 400 });
  }
  if (requestedConversation && requestedConversation.length > 1_000) {
    return NextResponse.json({ error: "The conversation identifier is too long." }, { status: 400 });
  }
  const forceRefresh = searchParams.get("refresh") === "1";
  const cursorParam = searchParams.get("cursor");
  const offset = cursorParam === null ? 0 : Number(cursorParam);
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1_000_000) {
    return NextResponse.json({ error: "The inbox page cursor is invalid." }, { status: 400 });
  }
  const { data: pageSettings, error: pageSettingsError } = await getSupabaseAdmin()
    .from("social_inbox_settings")
    .select("items_per_page")
    .eq("user_id", userId)
    .maybeSingle();
  if (pageSettingsError && !isCacheSchemaMissing(pageSettingsError)) {
    return NextResponse.json(
      { error: `Could not load inbox page settings. (${pageSettingsError.message})` },
      { status: 503 },
    );
  }
  const pageSize = pageSettings?.items_per_page === 50 || pageSettings?.items_per_page === 100
    ? pageSettings.items_per_page
    : 20;
  const messages: InboxMessage[] = [];
  const errors: PlatformError[] = [];
  const connected: PlatformName[] = [];
  const fallbacks: Partial<Record<PlatformName, PlatformFallback>> = {};
  type CachedInboxRows = Awaited<ReturnType<typeof readCachedItems<InboxMessage>>>;
  let fallbackCacheLoaded = false;
  const fallbackRows: Partial<Record<PlatformName, { comments: CachedInboxRows; dms: CachedInboxRows }>> = {};
  let fallbackCommentSync: Awaited<ReturnType<typeof readCacheSync>> = [];
  let fallbackDmSync: Awaited<ReturnType<typeof readCacheSync>> = [];
  const platformStatuses: Record<PlatformName, PlatformStatus> = {
    youtube: { status: "not_connected" },
    facebook: { status: "not_connected" },
    instagram: { status: "not_connected" },
    tiktok: { status: "not_connected" },
    gmail: { status: "not_connected" },
  };
  if (pageSettingsError) {
    errors.push({
      platform: "youtube",
      kind: "notice",
      noticeId: "inbox-settings-migration",
      message: getNoticeById("inbox-settings-migration").message,
    });
  }

  const loadFallbackCache = async () => {
    if (fallbackCacheLoaded) return;
    fallbackCacheLoaded = true;
    try {
      const [platformRows, commentSync, dmSync] = await Promise.all([
        Promise.all(jobs.map(async ({ platform }) => {
          const [comments, dms] = await Promise.all([
            readCachedItems<InboxMessage>(userId, "comments", { platform, limit: 1_000 }),
            readCachedItems<InboxMessage>(userId, "dms", { platform, limit: 1_000 }),
          ]);
          return [platform, { comments, dms }] as const;
        })),
        readCacheSync(userId, "comments"),
        readCacheSync(userId, "dms"),
      ]);
      for (const [platform, rows] of platformRows) fallbackRows[platform] = rows;
      fallbackCommentSync = commentSync;
      fallbackDmSync = dmSync;
    } catch (error) {
      console.error("Could not read saved inbox data for live-refresh fallback:", error);
      errors.push({
        platform: "youtube",
        message: `Saved inbox data could not be loaded: ${simpleError(error)}`,
        kind: "notice",
      });
    }
  };
  if (forceRefresh) await loadFallbackCache();

  const addSavedFallback = (
    platform: PlatformName,
    entity: "comments" | "dms",
    reason: string,
  ) => {
    const savedRows = fallbackRows[platform]?.[entity] ?? [];
    const syncRows = entity === "comments" ? fallbackCommentSync : fallbackDmSync;
    messages.push(
      ...savedRows
        .map((row) => row.item.data),
    );
    const lastSyncedAt =
      syncRows.find((row) => row.platform === platform)?.lastSyncedAt ??
      savedRows[0]?.lastSyncedAt;
    const previous = fallbacks[platform];
    fallbacks[platform] = {
      lastSyncedAt: oldestSyncAt([previous?.lastSyncedAt, lastSyncedAt]),
      reason: previous ? `${previous.reason}; ${reason}` : reason,
    };
  };

  if (!forceRefresh) {
    try {
      const [commentRows, initialDmRows, commentSync, initialDmSync] = await Promise.all([
        readCachedItems<InboxMessage>(userId, "comments", { limit: summaryOnly ? undefined : 1_000 }),
        commentsOnly ? Promise.resolve([]) : readCachedItems<InboxMessage>(userId, "dms", { limit: summaryOnly ? undefined : 1_000 }),
        readCacheSync(userId, "comments"),
        commentsOnly ? Promise.resolve([]) : readCacheSync(userId, "dms"),
      ]);
      let dmRows = initialDmRows;
      let dmSync = initialDmSync;
      const connectedFromCache = [...new Set([
        ...commentSync.map((row) => row.platform),
        ...(!commentsOnly
          ? dmSync.filter((row) => row.platform === "gmail").map((row) => row.platform)
          : []),
      ])];
      const hasDmSyncForConnectedPlatforms = connectedFromCache
        .filter((platform) =>
          platform === "facebook" || platform === "instagram" || platform === "gmail",
        )
        .every((platform) => dmSync.some((row) => row.platform === platform));
      const platformStatuses = await loadPlatformStatuses(userId);
      const gmailNeedsInitialSync = !commentsOnly &&
        platformStatuses.gmail.status === "connected" &&
        !dmSync.some((row) => row.platform === "gmail");
      const hasEnoughSync = dmsOnly
        ? dmSync.length > 0 && !gmailNeedsInitialSync
        : (commentSync.length > 0 || (!commentsOnly && dmSync.some((row) => row.platform === "gmail"))) &&
          (commentsOnly || hasDmSyncForConnectedPlatforms) &&
          !gmailNeedsInitialSync;
      if (hasEnoughSync) {
        let gmailRefreshError: unknown;
        const gmailSyncRow = dmSync.find((row) => row.platform === "gmail");
        if (
          !summaryOnly &&
          !commentsOnly &&
          !dmsOnly &&
          !requestedConversation &&
          !requestedMessageId &&
          gmailSyncRow?.lastSyncedAt &&
          Date.now() - Date.parse(gmailSyncRow.lastSyncedAt) >= 5 * 60_000
        ) {
          try {
            const gmailAccounts = await getAccounts(userId, "gmail");
            if (gmailAccounts.length > 0) {
              await syncGmailInbox(userId, gmailAccounts);
              [dmRows, dmSync] = await Promise.all([
                readCachedItems<InboxMessage>(userId, "dms", { limit: 1_000 }),
                readCacheSync(userId, "dms"),
              ]);
            }
          } catch (error) {
            gmailRefreshError = error;
          }
        }
        const cachedErrors: PlatformError[] = (Object.entries(platformStatuses) as [PlatformName, PlatformStatus][])
          .filter(([, state]) => state.status === "token_expired" || state.status === "unavailable")
          .map(([platform, state]) => ({
            platform,
            message: state.message || (state.status === "token_expired"
              ? "The access token has expired."
              : "This platform could not be loaded."),
            reconnect: state.status === "token_expired" ||
              platform === "facebook" || platform === "instagram",
          }));
        const gmailCooldown = getGmailCooldown(userId);
        if (gmailCooldown) {
          cachedErrors.push({
            platform: "gmail",
            kind: "notice",
            message: gmailBusyNotice,
            details: gmailCooldown.details,
          });
        } else if (gmailRefreshError) {
          cachedErrors.push({
            platform: "gmail",
            message: simpleError(gmailRefreshError),
            reconnect: gmailRefreshError instanceof GoogleReconnectRequiredError &&
              gmailRefreshError.tokenExpired,
          });
        }
        const allCachedMessages = (dmsOnly
          ? dmRows.map((row) => row.item.data)
          : commentsOnly
            ? commentRows.map((row) => row.item.data)
            : [
                ...commentRows.map((row) => row.item.data),
                ...dmRows.map((row) => row.item.data),
              ])
          .filter((message) => !postId || message.postId === postId)
          .filter((message) => !postPlatform || message.platform === postPlatform)
          .filter((message) =>
            !requestedMessageId ||
            (message.platform === messagePlatform && message.id === requestedMessageId),
          )
          .filter((message) => !requestedConversation || getConversationKey(message) === requestedConversation);
        const stateError = await applyMessageStates(userId, allCachedMessages);
        const unreadCount = allCachedMessages.filter(
          (message) => !message.isRead && !(message.type === "dm" && message.senderName === "You"),
        ).length;
        if (summaryOnly) {
          return NextResponse.json(
            { unreadCount },
            { headers: { "Cache-Control": "no-store" } },
          );
        }
        allCachedMessages.sort((a, b) => (Date.parse(b.time) || 0) - (Date.parse(a.time) || 0));
        const commentMessages = allCachedMessages.filter((message) => message.type === "comment");
        const directMessages = allCachedMessages.filter((message) => message.type === "dm");
        const messages = requestedConversation
          ? allCachedMessages.slice(offset, offset + pageSize)
          : dmsOnly
            ? directMessages
            : [
                ...(commentsOnly ? [] : directMessages),
                ...commentMessages.slice(offset, offset + pageSize),
              ].sort((a, b) => (Date.parse(b.time) || 0) - (Date.parse(a.time) || 0));
        const syncTimes = [...commentSync, ...dmSync].map((row) => row.lastSyncedAt);
        const lastSyncedAt = latestSyncAt(syncTimes);
        if (syncTimes.some((time) => Date.now() - (Date.parse(time) || 0) > 60_000)) {
          after(() => refreshInboxCache(userId, commentsOnly && !dmsOnly));
        }
        return NextResponse.json(
          {
            messages,
            connected: dmsOnly
              ? [...new Set(dmSync.map((row) => row.platform))]
              : connectedFromCache,
            platformStatuses,
            errors: cachedErrors,
            stateError,
            unreadCount,
            lastSyncedAt: lastSyncedAt ?? null,
            lastUpdated: lastSyncedAt ?? null,
            gmailCooldownUntil: gmailCooldown?.until ?? null,
            nextCursor: requestedConversation
              ? offset + pageSize < allCachedMessages.length ? String(offset + pageSize) : null
              : !dmsOnly && offset + pageSize < commentMessages.length
                ? String(offset + pageSize)
                : null,
          },
          { headers: { "Cache-Control": "no-store" } },
        );
      }
    } catch (error) {
      errors.push({
        platform: "youtube",
        message: `Server cache could not be read: ${simpleError(error)}`,
        kind: "notice",
      });
    }
  }

  if (!fallbackCacheLoaded) await loadFallbackCache();

  await Promise.all(
    jobs.map(async ({ platform, accountPlatform }) => {
      let accounts: Awaited<ReturnType<typeof getAccounts>>;
      try {
        accounts = await getAccounts(userId, accountPlatform);
      } catch (error) {
        platformStatuses[platform] = { status: "unavailable", message: simpleError(error) };
        errors.push({
          platform,
          message: simpleError(error),
        });
        addSavedFallback(platform, "comments", simpleError(error));
        if (!commentsOnly) addSavedFallback(platform, "dms", simpleError(error));
        return;
      }

      if (accounts.length === 0) return;
      connected.push(platform);

      const adapter = platforms[platform];
      platformStatuses[platform] = getAccountStatus(accounts[0], platform);
      if (platform === "gmail") {
        if (commentsOnly) return;
        try {
          messages.push(...(await syncGmailInbox(userId, accounts, true)));
        } catch (error) {
          const account = accounts[0];
          const isQuota = error instanceof GmailQuotaError;
          const expired = isQuota ? false : await markExpiredToken(platform, account, error);
          addSavedFallback(platform, "dms", simpleError(error));
          if (expired) {
            platformStatuses[platform] = {
              status: "token_expired",
              message: simpleError(error),
            };
          } else if (!isQuota) {
            platformStatuses[platform] = {
              status: "unavailable",
              message: simpleError(error),
            };
          }
          errors.push({
            platform,
            message: isQuota ? gmailBusyNotice : simpleError(error),
            ...(isQuota ? { kind: "notice" as const, details: simpleError(error) } : {}),
            reconnect:
              error instanceof GoogleReconnectRequiredError && error.tokenExpired,
          });
        }
        return;
      }
      for (const account of accounts) {
        if (commentsOnly || !adapter.fetchDirectMessages) {
          try {
            messages.push(...(await fetchWithNotifications(
              userId,
              platform,
              () => adapter.fetchMessages(account),
            )));
          } catch (error) {
            if (isNoPageError(platform, error)) {
              platformStatuses[platform] = { status: "no_page" };
              continue;
            }
            const expired = await markExpiredToken(platform, account, error);
            if (!expired) platformStatuses[platform] = { status: "unavailable", message: simpleError(error) };
            addSavedFallback(platform, "comments", simpleError(error));
            if (expired) platformStatuses[platform] = { status: "token_expired", message: simpleError(error) };
            errors.push({
              platform,
              message: simpleError(error),
              ...(error instanceof MetaGraphApiError
                ? { status: error.status, ...(error.code === null ? {} : { code: error.code }) }
                : {}),
              reconnect:
                (platform === "youtube" && error instanceof GoogleReconnectRequiredError) ||
                platform === "facebook" ||
                platform === "instagram",
            });
          }
          continue;
        }

        const [contentResult, directMessageResult] = await Promise.allSettled([
          fetchWithNotifications(userId, platform, () => adapter.fetchMessages(account)),
          fetchWithNotifications(userId, platform, () => adapter.fetchDirectMessages!(account)),
        ]);
        if (contentResult.status === "fulfilled") {
          messages.push(...contentResult.value);
        } else {
          if (isNoPageError(platform, contentResult.reason)) {
            platformStatuses[platform] = { status: "no_page" };
          } else {
            const expired = await markExpiredToken(platform, account, contentResult.reason);
            if (expired) {
              platformStatuses[platform] = { status: "token_expired", message: simpleError(contentResult.reason) };
            } else {
              platformStatuses[platform] = { status: "unavailable", message: simpleError(contentResult.reason) };
            }
            addSavedFallback(platform, "comments", simpleError(contentResult.reason));
            errors.push({
              platform,
              message: simpleError(contentResult.reason),
              ...(contentResult.reason instanceof MetaGraphApiError
                ? {
                    status: contentResult.reason.status,
                    ...(contentResult.reason.code === null ? {} : { code: contentResult.reason.code }),
                  }
                : {}),
              reconnect: platform === "facebook" || platform === "instagram",
            });
          }
        }
        if (directMessageResult.status === "fulfilled") {
          messages.push(...directMessageResult.value);
        } else {
          if (isNoPageError(platform, directMessageResult.reason)) {
            platformStatuses[platform] = { status: "no_page" };
          } else {
            const expired = await markExpiredToken(platform, account, directMessageResult.reason);
            if (expired) {
              platformStatuses[platform] = { status: "token_expired", message: simpleError(directMessageResult.reason) };
            } else {
              platformStatuses[platform] = { status: "unavailable", message: simpleError(directMessageResult.reason) };
            }
            addSavedFallback(platform, "dms", simpleError(directMessageResult.reason));
            errors.push({
              platform,
              message: simpleError(directMessageResult.reason),
              ...(directMessageResult.reason instanceof MetaGraphApiError
                ? {
                    status: directMessageResult.reason.status,
                    ...(directMessageResult.reason.code === null ? {} : { code: directMessageResult.reason.code }),
                  }
                : {}),
              reconnect: platform === "facebook" || platform === "instagram",
            });
          }
        }
      }
    }),
  );

  if (platformStatuses.facebook.status === "no_page") {
    platformStatuses.instagram = { status: "no_page" };
  }

  for (const [platform, state] of Object.entries(platformStatuses) as [PlatformName, PlatformStatus][]) {
    if (
      (state.status === "token_expired" || state.status === "unavailable") &&
      !errors.some((error) => error.platform === platform && !error.noticeId)
    ) {
      errors.push({
        platform,
        message: state.message || (state.status === "token_expired"
          ? "The connection has expired."
          : "The platform could not be loaded."),
        reconnect: state.status === "token_expired" ||
          platform === "facebook" || platform === "instagram",
      });
    }
  }

  for (const platform of commentsOnly ? [] : ["facebook", "instagram"] as const) {
    if (
      connected.includes(platform) &&
      platformStatuses[platform].status !== "no_page" &&
      !messages.some((message) => message.platform === platform && message.type === "dm") &&
      !errors.some((error) => error.platform === platform && error.kind === "notice")
    ) {
      errors.push({
        platform,
        kind: "notice",
        noticeId: platform === "instagram"
          ? "instagram-no-dm-conversations"
          : "facebook-no-messenger-conversations",
        message: getNoticeById(
          platform === "instagram"
            ? "instagram-no-dm-conversations"
            : "facebook-no-messenger-conversations",
        ).message,
      });
    }
  }

  const stateError = await applyMessageStates(userId, messages);
  const unreadCount = messages.filter(
    (message) => !message.isRead && !(message.type === "dm" && message.senderName === "You"),
  ).length;
  try {
    await Promise.all(connected.filter((platform) => !fallbacks[platform]).map(async (platform) => {
      if (platform === "gmail") {
        if (commentsOnly) return;
        const platformDms = messages
          .filter((message) => message.platform === platform && message.type === "dm")
          .map((message) => ({ id: message.id, sortTime: message.time, data: message }));
        await writeCachedItems(userId, platform, "dms", platformDms);
        return;
      }
      const platformComments = messages
        .filter((message) => message.platform === platform && message.type === "comment")
        .map((message) => ({
          id: message.id,
          parentId: message.postId,
          sortTime: message.time,
          data: message,
        }));
      const platformDms = messages
        .filter((message) => message.platform === platform && message.type === "dm")
        .map((message) => ({ id: message.id, sortTime: message.time, data: message }));
      await Promise.all([
        writeCachedItems(userId, platform, "comments", platformComments),
        !commentsOnly ? writeCachedItems(userId, platform, "dms", platformDms) : Promise.resolve(),
        writeCacheSync(userId, platform, "comments", null),
        !commentsOnly && platform !== "youtube"
          ? writeCacheSync(userId, platform, "dms", null)
          : Promise.resolve(),
      ]);
    }));
  } catch (error) {
    errors.push({
      platform: "youtube",
      message: `Inbox loaded, but the server cache could not be updated: ${simpleError(error)}`,
      kind: "notice",
    });
  }

  messages.sort((a, b) => {
    const aTime = Date.parse(a.time) || 0;
    const bTime = Date.parse(b.time) || 0;
    return bTime - aTime;
  });
  const pageSource = messages
    .filter((message) => !dmsOnly || message.type === "dm")
    .filter((message) => !postId || message.postId === postId)
    .filter((message) => !postPlatform || message.platform === postPlatform)
    .filter((message) =>
      !requestedMessageId ||
      (message.platform === messagePlatform && message.id === requestedMessageId),
    )
    .filter((message) => !requestedConversation || getConversationKey(message) === requestedConversation);
  if (summaryOnly) {
    return NextResponse.json(
      { unreadCount },
      { headers: { "Cache-Control": "no-store" } },
    );
  }
  const commentMessages = pageSource.filter((message) => message.type === "comment");
  const directMessages = pageSource.filter((message) => message.type === "dm");
  const pageMessages = requestedConversation
    ? pageSource.slice(offset, offset + pageSize)
    : dmsOnly
      ? directMessages
      : [
          ...(commentsOnly ? [] : directMessages),
          ...commentMessages.slice(offset, offset + pageSize),
        ].sort((a, b) => (Date.parse(b.time) || 0) - (Date.parse(a.time) || 0));
  const liveSyncAt = new Date().toISOString();
  const lastSyncedAt = latestSyncAt([
    ...connected
      .filter((platform) => !fallbacks[platform])
      .map(() => liveSyncAt),
    ...Object.values(fallbacks)
      .map((fallback) => fallback?.lastSyncedAt)
      .filter((time): time is string => Boolean(time)),
  ]);

  return NextResponse.json(
    {
      messages: pageMessages,
      connected: [...new Set(connected)],
      platformStatuses,
      fallbacks,
      errors,
      stateError,
      unreadCount,
      nextCursor: requestedConversation
        ? offset + pageSize < pageSource.length ? String(offset + pageSize) : null
        : !dmsOnly && offset + pageSize < commentMessages.length
          ? String(offset + pageSize)
          : null,
      lastSyncedAt: lastSyncedAt ?? null,
      lastUpdated: lastSyncedAt ?? null,
      gmailCooldownUntil: getGmailCooldown(userId)?.until ?? null,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
