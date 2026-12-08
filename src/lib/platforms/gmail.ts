import type {
  AccountContext,
  InboxMessage,
  InboxReply,
  PlatformAdapter,
} from "@/lib/platforms/types";
import {
  getGoogleAccessToken,
  GoogleReconnectRequiredError,
} from "@/lib/google-token";

type GmailHeader = { name?: string; value?: string };

type GmailMessageResource = {
  id: string;
  threadId?: string;
  historyId?: string;
  internalDate?: string;
  labelIds?: string[];
  snippet?: string;
  payload?: {
    mimeType?: string;
    headers?: GmailHeader[];
    body?: { data?: string };
    parts?: GmailMessageResource["payload"][];
  };
};

type GmailThreadResource = {
  id: string;
  historyId?: string;
  snippet?: string;
  messages?: GmailMessageResource[];
};

type GmailApiResponse = {
  error?: {
    message?: string;
    errors?: Array<{ reason?: string }>;
  };
  threads?: Array<{ id: string }>;
  history?: Array<{
    messagesAdded?: Array<{ message?: GmailMessageResource }>;
    messagesDeleted?: Array<{ message?: GmailMessageResource }>;
    labelsAdded?: Array<{ message?: GmailMessageResource }>;
    labelsRemoved?: Array<{ message?: GmailMessageResource }>;
  }>;
  nextPageToken?: string;
  historyId?: string;
  messages?: GmailMessageResource[];
  id?: string;
  internalDate?: string;
};

export type GmailLabelChanges = {
  isRead?: boolean;
  isStarred?: boolean;
  isDone?: boolean;
};

export type GmailSyncResult = {
  messages: InboxMessage[];
  historyId: string | null;
  removedThreadIds: string[];
};

export class GmailQuotaError extends Error {
  constructor(
    message: string,
    readonly cooldownUntil: number,
  ) {
    super(message);
    this.name = "GmailQuotaError";
  }
}

class GmailApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly reason?: string,
  ) {
    super(message);
    this.name = "GmailApiError";
  }
}

const gmailCooldowns = new Map<string, { until: number; details: string }>();
const openedThreadCache = new Map<string, Promise<InboxMessage>>();

export function getGmailCooldown(userId: string) {
  const cooldown = gmailCooldowns.get(userId);
  if (!cooldown || cooldown.until <= Date.now()) {
    if (cooldown) gmailCooldowns.delete(userId);
    return null;
  }
  return cooldown;
}

function getHeader(message: GmailMessageResource, name: string) {
  return message.payload?.headers?.find(
    (header) => header.name?.toLocaleLowerCase() === name.toLocaleLowerCase(),
  )?.value ?? "";
}

function decodeHeader(value: string) {
  return value.replace(/=\?UTF-8\?([BQ])\?([^?]+)\?=/gi, (encoded, encoding: string, data: string) => {
    try {
      if (encoding.toLocaleUpperCase() === "B") {
        return Buffer.from(data, "base64").toString("utf8");
      }
      const bytes = data
        .replace(/_/g, " ")
        .replace(/=([0-9a-f]{2})/gi, (_match, hex: string) =>
          String.fromCharCode(Number.parseInt(hex, 16)),
        );
      return Buffer.from(bytes, "binary").toString("utf8");
    } catch {
      return encoded;
    }
  });
}

function parseAddress(value: string) {
  const cleaned = value.replace(/[\r\n]/g, " ").trim();
  const match = cleaned.match(/^(.*?)\s*<([^<>]+)>$/);
  const email = (match?.[2] ?? cleaned).trim();
  if (!/^[^\s<>]+@[^\s<>]+$/.test(email)) return null;
  const name = decodeHeader((match?.[1] ?? "").trim().replace(/^["']|["']$/g, ""));
  return { email, name: name || email };
}

function isMe(message: GmailMessageResource, accountEmail: string) {
  const from = parseAddress(getHeader(message, "From"));
  return Boolean(
    (accountEmail && from?.email.toLocaleLowerCase() === accountEmail.toLocaleLowerCase()) ||
      message.labelIds?.includes("SENT"),
  );
}

function decodeBody(payload: GmailMessageResource["payload"], mimeType: string): string {
  if (!payload) return "";
  if (payload.mimeType === mimeType && payload.body?.data) {
    return Buffer.from(payload.body.data, "base64url").toString("utf8").trim();
  }
  for (const part of payload.parts ?? []) {
    const body = decodeBody(part, mimeType);
    if (body) return body;
  }
  return "";
}

function messageTime(message: GmailMessageResource) {
  const timestamp = Number(message.internalDate);
  return Number.isFinite(timestamp) && timestamp > 0
    ? new Date(timestamp).toISOString()
    : new Date().toISOString();
}

function safeHeader(value: string) {
  return value.replace(/[\r\n]+/g, " ").trim();
}

function encodeSubject(value: string) {
  const subject = safeHeader(value);
  return /[^\x20-\x7e]/.test(subject)
    ? `=?UTF-8?B?${Buffer.from(subject, "utf8").toString("base64")}?=`
    : subject;
}

function uniqueReferences(messages: GmailMessageResource[]) {
  const references = new Set<string>();
  for (const message of messages) {
    const prior = getHeader(message, "References");
    for (const reference of prior.split(/\s+/).filter(Boolean)) references.add(reference);
    const messageId = getHeader(message, "Message-ID");
    if (messageId) references.add(messageId);
  }
  return [...references].slice(-20).join(" ");
}

function getReplyDetails(messages: GmailMessageResource[], accountEmail: string) {
  const orderedMessages = [...messages].sort(
    (a, b) => Number(a.internalDate || 0) - Number(b.internalDate || 0),
  );
  const latestIncoming = [...orderedMessages]
    .reverse()
    .find((message) => !isMe(message, accountEmail));
  const participantMessage = latestIncoming ?? orderedMessages[orderedMessages.length - 1];
  if (!participantMessage) throw new Error("Gmail returned an empty thread.");

  const recipient = parseAddress(
    getHeader(participantMessage, "Reply-To") || getHeader(participantMessage, "From"),
  );
  if (!recipient || recipient.email.toLocaleLowerCase() === accountEmail.toLocaleLowerCase()) {
    throw new Error("Gmail could not identify a reply recipient for this thread.");
  }
  const latestMessage = orderedMessages[orderedMessages.length - 1];
  const inReplyTo =
    getHeader(latestMessage, "Message-ID") ||
    getHeader(participantMessage, "Message-ID");
  if (!inReplyTo) throw new Error("Gmail thread is missing its Message-ID header.");

  const subject = decodeHeader(
    getHeader(participantMessage, "Subject") || getHeader(latestMessage, "Subject"),
  ) || "(No subject)";
  return {
    to: recipient.email,
    subject: /^re:/i.test(subject) ? subject : `Re: ${subject}`,
    inReplyTo,
    references: uniqueReferences(orderedMessages),
  };
}

async function gmailRequest(
  path: string,
  context: AccountContext,
  init: RequestInit = {},
  counter?: { calls: number },
): Promise<GmailApiResponse> {
  const send = async (accessToken: string) => {
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${accessToken}`);
    if (counter) counter.calls += 1;
    return fetch(`https://gmail.googleapis.com/gmail/v1/${path}`, {
      ...init,
      headers,
      cache: "no-store",
    });
  };

  const existingCooldown = getGmailCooldown(context.userId);
  if (existingCooldown) {
    throw new GmailQuotaError(existingCooldown.details, existingCooldown.until);
  }

  for (let attempt = 0; attempt < 3; attempt += 1) {
    let response = await send(await getGoogleAccessToken(context, false, "gmail"));
    if (response.status === 401) {
      response = await send(await getGoogleAccessToken(context, true, "gmail"));
      if (response.status === 401) throw new GoogleReconnectRequiredError("gmail");
    }

    let data: GmailApiResponse;
    try {
      data = await response.json() as GmailApiResponse;
    } catch {
      throw new Error(`Gmail returned an invalid response (HTTP ${response.status}).`);
    }
    const reason = data.error?.errors?.find((item) =>
      item.reason === "rateLimitExceeded" ||
      item.reason === "userRateLimitExceeded",
    )?.reason ?? data.error?.errors?.[0]?.reason;
    const isQuotaError = response.status === 429 ||
      (response.status === 403 &&
        (reason === "rateLimitExceeded" || reason === "userRateLimitExceeded"));
    if (isQuotaError) {
      const details = data.error?.message || `Gmail returned HTTP ${response.status}.`;
      if (attempt === 2) {
        const until = Date.now() + 60_000;
        gmailCooldowns.set(context.userId, { until, details });
        throw new GmailQuotaError(details, until);
      }

      const retryAfter = response.headers.get("Retry-After");
      const retryAfterMs = retryAfter
        ? Number.isFinite(Number(retryAfter))
          ? Number(retryAfter) * 1_000
          : Math.max(0, Date.parse(retryAfter) - Date.now())
        : 0;
      const backoffMs = 500 * 2 ** attempt + Math.random() * 500;
      await new Promise((resolve) => setTimeout(resolve, Math.max(retryAfterMs, backoffMs)));
      continue;
    }
    if (!response.ok) {
      throw new GmailApiError(
        data.error?.message || `Gmail returned HTTP ${response.status}.`,
        response.status,
        reason,
      );
    }
    return data;
  }
  throw new Error("Gmail request retries were exhausted.");
}

function buildInboxMessage(
  context: AccountContext,
  thread: GmailThreadResource,
  accountEmail: string,
): InboxMessage | null {
  const threadMessages = [...(thread.messages ?? [])].sort(
    (a, b) => Number(a.internalDate || 0) - Number(b.internalDate || 0),
  );
  if (!thread.id || threadMessages.length === 0) return null;

  const latestIncoming = [...threadMessages]
    .reverse()
    .find((message) => !isMe(message, accountEmail));
  const participantMessage = latestIncoming ?? threadMessages[threadMessages.length - 1];
  const participant = parseAddress(getHeader(participantMessage, "From"));
  const replyToAddress = parseAddress(
    getHeader(participantMessage, "Reply-To") || getHeader(participantMessage, "From"),
  )?.email;
  const latestMessage = threadMessages[threadMessages.length - 1];
  const subject = decodeHeader(getHeader(participantMessage, "Subject") ||
    getHeader(latestMessage, "Subject")) || "(No subject)";
  const hasBody = threadMessages.some((message) =>
    Boolean(message.payload?.body?.data || message.payload?.parts?.length),
  );
  const replies: InboxReply[] | undefined = hasBody
    ? threadMessages.map((message) => {
        const from = parseAddress(getHeader(message, "From"));
        const text = decodeBody(message.payload, "text/plain") || message.snippet || "";
        return {
          id: message.id,
          senderName: isMe(message, accountEmail) ? "You" : from?.name || "Gmail user",
          senderEmail: from?.email,
          senderPhoto: "",
          text,
          snippet: message.snippet || text,
          htmlBody: decodeBody(message.payload, "text/html") || undefined,
          time: messageTime(message),
          isMe: isMe(message, accountEmail),
        };
      })
    : undefined;
  const snippet = thread.snippet || latestMessage.snippet || "";
  return {
    id: `${context.providerAccountId}:${thread.id}`,
    platform: "gmail",
    type: "dm",
    senderName: participant?.name || "Gmail user",
    senderEmail: participant?.email,
    senderPhoto: "",
    text: snippet,
    subject,
    snippet,
    replyToAddress,
    time: messageTime(latestMessage),
    link: `https://mail.google.com/mail/u/0/#inbox/${encodeURIComponent(thread.id)}`,
    isRead: !threadMessages.some((message) => message.labelIds?.includes("UNREAD")),
    replies,
    gmailHistoryId: thread.historyId ?? latestMessage.historyId,
    replyTarget: {
      kind: "gmail-dm",
      id: thread.id,
      accountId: context.providerAccountId,
    },
  };
}

function threadQuery(
  threadId: string,
  format: "metadata" | "full",
  metadataHeaders = ["From", "Subject", "Date"],
) {
  const query = new URLSearchParams({ format });
  if (format === "metadata") {
    for (const header of metadataHeaders) query.append("metadataHeaders", header);
    query.set(
      "fields",
      "id,historyId,snippet,messages(id,threadId,historyId,internalDate,labelIds,snippet,payload(headers(name,value)))",
    );
  }
  return `users/me/threads/${encodeURIComponent(threadId)}?${query.toString()}`;
}

async function fetchThread(
  context: AccountContext,
  threadId: string,
  format: "metadata" | "full" = "metadata",
  counter?: { calls: number },
  metadataHeaders?: string[],
) {
  const result = await gmailRequest(
    threadQuery(threadId, format, metadataHeaders),
    context,
    {},
    counter,
  );
  return result as GmailThreadResource;
}

function highestHistoryId(historyIds: Array<string | undefined>) {
  return historyIds
    .filter((id): id is string => Boolean(id && /^\d+$/.test(id)))
    .sort((a, b) => BigInt(a) > BigInt(b) ? -1 : BigInt(a) < BigInt(b) ? 1 : 0)[0] ?? null;
}

async function fetchThreadMetadataBatch(
  context: AccountContext,
  threadIds: string[],
  counter: { calls: number },
) {
  const threads: GmailThreadResource[] = [];
  for (let offset = 0; offset < threadIds.length; offset += 5) {
    const batch = await Promise.all(
      threadIds.slice(offset, offset + 5).map((id) =>
        fetchThread(context, id, "metadata", counter),
      ),
    );
    threads.push(...batch);
  }
  return threads;
}

export async function fetchGmailMessagesWithHistory(
  context: AccountContext,
  previousHistoryId: string | null,
): Promise<GmailSyncResult> {
  const counter = { calls: 0 };
  const accountEmail =
    typeof context.metadata.accountEmail === "string" ? context.metadata.accountEmail : "";
  try {
    if (previousHistoryId) {
      try {
        const changedIds = new Set<string>();
        const removedIds = new Set<string>();
        let pageToken: string | undefined;
        let latestHistoryId = previousHistoryId;
        do {
          const query = new URLSearchParams({
            startHistoryId: previousHistoryId,
            maxResults: "100",
            fields: "history(id,messagesAdded(message(threadId)),messagesDeleted(message(threadId)),labelsAdded(message(threadId)),labelsRemoved(message(threadId))),nextPageToken,historyId",
          });
          if (pageToken) query.set("pageToken", pageToken);
          const result = await gmailRequest(
            `users/me/history?${query.toString()}`,
            context,
            {},
            counter,
          );
          latestHistoryId = result.historyId ?? latestHistoryId;
          for (const record of result.history ?? []) {
            for (const change of [
              ...(record.messagesAdded ?? []),
              ...(record.messagesDeleted ?? []),
              ...(record.labelsAdded ?? []),
              ...(record.labelsRemoved ?? []),
            ]) {
              const threadId = change.message?.threadId;
              if (threadId) changedIds.add(threadId);
            }
          }
          pageToken = result.nextPageToken;
        } while (pageToken);

        const threads: GmailThreadResource[] = [];
        for (const threadId of changedIds) {
          try {
            threads.push(await fetchThread(context, threadId, "metadata", counter));
          } catch (error) {
            if (error instanceof GmailApiError && error.status === 404) {
              removedIds.add(threadId);
              continue;
            }
            throw error;
          }
        }
        const messages = threads.flatMap((thread) => {
          const message = buildInboxMessage(context, thread, accountEmail);
          if (!message) return [];
          const inInbox = thread.messages?.some((item) => item.labelIds?.includes("INBOX"));
          if (!inInbox) {
            removedIds.add(thread.id);
            return [];
          }
          return [message];
        });
        return {
          messages,
          historyId: latestHistoryId,
          removedThreadIds: [...removedIds],
        };
      } catch (error) {
        if (!(error instanceof GmailApiError && error.status === 404)) throw error;
      }
    }

    const query = new URLSearchParams({ maxResults: "20", labelIds: "INBOX" });
    const list = await gmailRequest(`users/me/threads?${query.toString()}`, context, {}, counter);
    const threads = await fetchThreadMetadataBatch(
      context,
      (list.threads ?? []).map((thread) => thread.id),
      counter,
    );
    const messages = threads.flatMap((thread) => {
      const message = buildInboxMessage(context, thread, accountEmail);
      return message ? [message] : [];
    });
    let historyId: string | null = highestHistoryId(threads.map((thread) => thread.historyId));
    if (!historyId && threads.length === 0) {
      const profile = await gmailRequest("users/me/profile?fields=historyId", context, {}, counter);
      historyId = profile.historyId ?? null;
    }
    return { messages, historyId, removedThreadIds: [] };
  } finally {
    if (process.env.NODE_ENV === "development") {
      console.info(`[Gmail] refresh: ${counter.calls} API calls`);
    }
  }
}

export async function fetchOpenedGmailThread(
  context: AccountContext,
  threadId: string,
  historyId: string,
) {
  const cacheKey = `${context.userId}:${context.providerAccountId}:${threadId}:${historyId}`;
  const cached = openedThreadCache.get(cacheKey);
  if (cached) {
    if (process.env.NODE_ENV === "development") {
      console.info(`[Gmail] opened thread ${threadId}: 0 API calls (cached)`);
    }
    return cached;
  }

  const request = (async () => {
    const counter = { calls: 0 };
    try {
      const thread = await fetchThread(context, threadId, "full", counter);
      const accountEmail =
        typeof context.metadata.accountEmail === "string" ? context.metadata.accountEmail : "";
      const message = buildInboxMessage(context, thread, accountEmail);
      if (!message) throw new Error("Gmail returned an empty thread.");
      return message;
    } finally {
      if (process.env.NODE_ENV === "development") {
        console.info(`[Gmail] opened thread ${threadId}: ${counter.calls} API calls`);
      }
    }
  })();
  openedThreadCache.set(cacheKey, request);
  if (openedThreadCache.size > 200) {
    const oldestKey = openedThreadCache.keys().next().value;
    if (oldestKey) openedThreadCache.delete(oldestKey);
  }
  try {
    return await request;
  } catch (error) {
    openedThreadCache.delete(cacheKey);
    throw error;
  }
}

export function modifyGmailThread(
  context: AccountContext,
  threadId: string,
  changes: GmailLabelChanges,
) {
  const addLabelIds: string[] = [];
  const removeLabelIds: string[] = [];
  if (changes.isRead !== undefined) {
    (changes.isRead ? removeLabelIds : addLabelIds).push("UNREAD");
  }
  if (changes.isStarred !== undefined) {
    (changes.isStarred ? addLabelIds : removeLabelIds).push("STARRED");
  }
  if (changes.isDone !== undefined) {
    (changes.isDone ? removeLabelIds : addLabelIds).push("INBOX");
  }
  return gmailRequest(
    `users/me/threads/${encodeURIComponent(threadId)}/modify`,
    context,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ addLabelIds, removeLabelIds }),
    },
  ).then(() => undefined);
}

export const gmail: PlatformAdapter = {
  connect() {
    return "/api/connect/google?platform=gmail";
  },

  async fetchMessages(context: AccountContext): Promise<InboxMessage[]> {
    return (await fetchGmailMessagesWithHistory(context, null)).messages;
  },

  async reply(
    context: AccountContext,
    message: InboxMessage,
    text: string,
  ): Promise<InboxReply> {
    const target = message.replyTarget;
    if (target?.kind !== "gmail-dm" || target.accountId !== context.providerAccountId) {
      throw new Error("This Gmail thread cannot be replied to with the selected account.");
    }
    const thread = await fetchThread(
      context,
      target.id,
      "metadata",
      undefined,
      ["From", "Reply-To", "Subject", "Message-ID", "References"],
    );
    const accountEmail =
      typeof context.metadata.accountEmail === "string" ? context.metadata.accountEmail : "";
    const replyDetails = getReplyDetails(thread.messages ?? [], accountEmail);

    const rawMessage = [
      `To: ${safeHeader(replyDetails.to)}`,
      `Subject: ${encodeSubject(replyDetails.subject)}`,
      `In-Reply-To: ${safeHeader(replyDetails.inReplyTo)}`,
      `References: ${safeHeader(replyDetails.references)}`,
      "MIME-Version: 1.0",
      "Content-Type: text/plain; charset=UTF-8",
      "Content-Transfer-Encoding: 8bit",
      "",
      text.replace(/\r?\n/g, "\r\n"),
    ].join("\r\n");
    const result = await gmailRequest(
      "users/me/messages/send",
      context,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          raw: Buffer.from(rawMessage, "utf8").toString("base64url"),
          threadId: target.id,
        }),
      },
    );
    return {
      id: result.id || `local-${Date.now()}`,
      senderName: "You",
      senderPhoto: "",
      text,
      time: result.internalDate
        ? messageTime({ id: result.id || "", internalDate: result.internalDate })
        : new Date().toISOString(),
      isMe: true,
    };
  },

  async markRead(context: AccountContext, threadId: string) {
    await modifyGmailThread(context, threadId, { isRead: true });
  },

  async markUnread(context: AccountContext, threadId: string) {
    await modifyGmailThread(context, threadId, { isRead: false });
  },
};
