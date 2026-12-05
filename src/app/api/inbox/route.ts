import { after } from "next/server";
import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { GoogleReconnectRequiredError } from "@/lib/google-token";
import { markConnectedAccountExpired } from "@/lib/connected-accounts";
import { getAccounts } from "@/lib/platforms/accounts";
import { platforms } from "@/lib/platforms/index";
import { MetaGraphApiError } from "@/lib/platforms/meta-api-error";
import type {
  AccountContext,
  ConnectionStatus,
  InboxMessage,
  PlatformName,
} from "@/lib/platforms/types";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { isCacheSchemaMissing } from "@/lib/app-settings";
import {
  readCacheSync,
  readCachedItems,
  writeCachedItems,
  writeCacheSync,
} from "@/lib/server-cache";

type PlatformError = {
  platform: PlatformName;
  message: string;
  status?: number;
  code?: number;
  kind?: "notice";
  reconnect?: boolean;
};

type PlatformStatus = {
  status: ConnectionStatus;
  message?: string;
};

function simpleError(error: unknown) {
  if (error instanceof Error) return error.message;
  return "This account could not be loaded.";
}

function conversationKey(message: InboxMessage) {
  const target = message.replyTarget?.id ?? "";
  const recipientId = target.includes("|") ? target.slice(target.indexOf("|") + 1) : target;
  const identity = recipientId || message.link || message.senderName.toLocaleLowerCase();
  return `${message.platform}:${identity}`;
}

const jobs: Array<{
  platform: PlatformName;
  accountPlatform: "google" | "facebook" | "instagram";
}> = [
  { platform: "youtube", accountPlatform: "google" },
  { platform: "facebook", accountPlatform: "facebook" },
  { platform: "instagram", accountPlatform: "instagram" },
];

function getAccountStatus(
  account: AccountContext | undefined,
  platform: PlatformName,
): PlatformStatus {
  if (!account?.accessToken) return { status: "not_connected" };
  if (
    account.metadata.tokenStatus === "expired" ||
    (platform !== "youtube" &&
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
      return [platform, getAccountStatus(accounts[0], platform)] as const;
    } catch (error) {
      return [platform, {
        status: "unavailable",
        message: simpleError(error),
      } satisfies PlatformStatus] as const;
    }
  }));
  return Object.fromEntries(entries) as Record<PlatformName, PlatformStatus>;
}

async function markExpiredToken(
  platform: PlatformName,
  account: AccountContext,
  error: unknown,
) {
  if (
    platform === "youtube" ||
    !(error instanceof MetaGraphApiError) ||
    error.code !== 190
  ) {
    return false;
  }

  try {
    await markConnectedAccountExpired({
      userId: account.userId,
      platform,
      providerAccountId: account.providerAccountId,
      message: error.message,
    });
  } catch (persistenceError) {
    console.error(`Could not persist expired ${platform} token status:`, persistenceError);
  }
  return true;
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
      message.isRead = state?.is_read ?? false;
      message.isDone = state?.is_done ?? false;
      message.isStarred = state?.is_starred ?? false;
      message.isReplied = state?.is_replied ?? false;
    }
    return undefined;
  } catch (error) {
    for (const message of messages) {
      message.isRead = false;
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
    for (const account of accounts) {
      try {
        const adapter = platforms[platform];
        const comments = await adapter.fetchMessages(account);
        await writeCachedItems(
          userId,
          platform,
          "comments",
          comments.map((message) => ({
            id: message.id,
            parentId: message.postId,
            sortTime: message.time,
            data: message,
          })),
        );
        if (!commentsOnly && adapter.fetchDirectMessages) {
          const dms = await adapter.fetchDirectMessages(account);
          await writeCachedItems(
            userId,
            platform,
            "dms",
            dms.map((message) => ({ id: message.id, sortTime: message.time, data: message })),
          );
        }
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
  const postPlatform = postPlatformParam === "youtube" ||
    postPlatformParam === "facebook" ||
    postPlatformParam === "instagram"
    ? postPlatformParam
    : null;
  const requestedConversation = searchParams.get("conversation");
  if (postPlatformParam && !postPlatform) {
    return NextResponse.json({ error: "That post platform is not supported." }, { status: 400 });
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
  const platformStatuses: Record<PlatformName, PlatformStatus> = {
    youtube: { status: "not_connected" },
    facebook: { status: "not_connected" },
    instagram: { status: "not_connected" },
  };
  if (pageSettingsError) {
    errors.push({
      platform: "youtube",
      kind: "notice",
      message: "Inbox settings and server cache need the Supabase cache/settings migration. Using the default page size for now.",
    });
  }

  if (!forceRefresh) {
    try {
      const [commentRows, dmRows, commentSync, dmSync] = await Promise.all([
        readCachedItems<InboxMessage>(userId, "comments", { limit: summaryOnly ? undefined : 1_000 }),
        commentsOnly ? Promise.resolve([]) : readCachedItems<InboxMessage>(userId, "dms", { limit: summaryOnly ? undefined : 1_000 }),
        readCacheSync(userId, "comments"),
        commentsOnly ? Promise.resolve([]) : readCacheSync(userId, "dms"),
      ]);
      const connectedFromCache = [...new Set(commentSync.map((row) => row.platform))];
      const hasDmSyncForConnectedPlatforms = connectedFromCache
        .filter((platform) => platform === "facebook" || platform === "instagram")
        .every((platform) => dmSync.some((row) => row.platform === platform));
      const hasEnoughSync = dmsOnly
        ? dmSync.length > 0
        : commentSync.length > 0 && (commentsOnly || hasDmSyncForConnectedPlatforms);
      if (hasEnoughSync) {
        const platformStatuses = await loadPlatformStatuses(userId);
        const cachedErrors = (Object.entries(platformStatuses) as [PlatformName, PlatformStatus][])
          .filter(([, state]) => state.status === "token_expired")
          .map(([platform, state]) => ({
            platform,
            message: state.message || "The access token has expired.",
            reconnect: true,
          }));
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
          .filter((message) => !requestedConversation || conversationKey(message) === requestedConversation);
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
        const syncTimes = [...commentSync, ...dmSync].map((row) => Date.parse(row.lastSyncedAt) || 0);
        if (syncTimes.some((time) => Date.now() - time > 60_000)) {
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
            lastUpdated: new Date(Math.min(...syncTimes)).toISOString(),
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
        return;
      }

      if (accounts.length === 0) return;
      connected.push(platform);

      const adapter = platforms[platform];
      platformStatuses[platform] = getAccountStatus(accounts[0], platform);
      for (const account of accounts) {
        if (commentsOnly || !adapter.fetchDirectMessages) {
          try {
            messages.push(...(await adapter.fetchMessages(account)));
          } catch (error) {
            const expired = await markExpiredToken(platform, account, error);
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
          adapter.fetchMessages(account),
          adapter.fetchDirectMessages(account),
        ]);
        if (contentResult.status === "fulfilled") {
          messages.push(...contentResult.value);
        } else {
          const expired = await markExpiredToken(platform, account, contentResult.reason);
          if (expired) platformStatuses[platform] = { status: "token_expired", message: simpleError(contentResult.reason) };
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
        if (directMessageResult.status === "fulfilled") {
          messages.push(...directMessageResult.value);
        } else {
          const expired = await markExpiredToken(platform, account, directMessageResult.reason);
          if (expired) platformStatuses[platform] = { status: "token_expired", message: simpleError(directMessageResult.reason) };
          errors.push({
            platform,
            message: simpleError(directMessageResult.reason),
            ...(directMessageResult.reason instanceof MetaGraphApiError
              ? {
                  status: directMessageResult.reason.status,
                  ...(directMessageResult.reason.code === null ? {} : { code: directMessageResult.reason.code }),
                }
              : {}),
            kind: "notice",
            reconnect: platform === "facebook" || platform === "instagram",
          });
        }
      }
    }),
  );

  for (const platform of commentsOnly ? [] : ["facebook", "instagram"] as const) {
    if (
      connected.includes(platform) &&
      !messages.some((message) => message.platform === platform && message.type === "dm") &&
      !errors.some((error) => error.platform === platform && error.kind === "notice")
    ) {
      errors.push({
        platform,
        kind: "notice",
        message:
          platform === "instagram"
            ? "Meta returned no Instagram conversations. If you expect DMs, enable Allow Access to Messages in Instagram Settings > Messages and story replies > Message controls > Connected tools."
            : "Meta returned no Facebook Messenger conversations. If you expect DMs, confirm this is the correct Page and that Page messaging access is enabled.",
      });
    }
  }

  const stateError = await applyMessageStates(userId, messages);
  const unreadCount = messages.filter(
    (message) => !message.isRead && !(message.type === "dm" && message.senderName === "You"),
  ).length;
  try {
    await Promise.all(connected.map(async (platform) => {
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
    .filter((message) => !requestedConversation || conversationKey(message) === requestedConversation);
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

  return NextResponse.json(
    {
      messages: pageMessages,
      connected: [...new Set(connected)],
      platformStatuses,
      errors,
      stateError,
      unreadCount,
      nextCursor: requestedConversation
        ? offset + pageSize < pageSource.length ? String(offset + pageSize) : null
        : !dmsOnly && offset + pageSize < commentMessages.length
          ? String(offset + pageSize)
          : null,
      lastUpdated: new Date().toISOString(),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
