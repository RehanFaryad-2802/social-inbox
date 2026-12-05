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
  snippet?: string;
  messages?: GmailMessageResource[];
};

type GmailApiResponse = {
  error?: { message?: string };
  threads?: Array<{ id: string }>;
  messages?: GmailMessageResource[];
  id?: string;
  internalDate?: string;
};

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
): Promise<GmailApiResponse> {
  const send = async (accessToken: string) => {
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${accessToken}`);
    return fetch(`https://gmail.googleapis.com/gmail/v1/${path}`, {
      ...init,
      headers,
      cache: "no-store",
    });
  };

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
  if (!response.ok) {
    throw new Error(data.error?.message || `Gmail returned HTTP ${response.status}.`);
  }
  return data;
}

async function fetchThread(context: AccountContext, threadId: string) {
  const result = await gmailRequest(
    `users/me/threads/${encodeURIComponent(threadId)}?format=full`,
    context,
  );
  return result as GmailThreadResource;
}

export const gmail: PlatformAdapter = {
  connect() {
    return "/api/connect/google?platform=gmail";
  },

  async fetchMessages(context: AccountContext): Promise<InboxMessage[]> {
    const query = new URLSearchParams({ maxResults: "30", labelIds: "INBOX" });
    const list = await gmailRequest(`users/me/threads?${query.toString()}`, context);
    const threads = await Promise.all(
      (list.threads ?? []).map((thread) => fetchThread(context, thread.id)),
    );
    const accountEmail =
      typeof context.metadata.accountEmail === "string" ? context.metadata.accountEmail : "";

    return threads.flatMap((thread) => {
      const threadMessages = [...(thread.messages ?? [])].sort(
        (a, b) => Number(a.internalDate || 0) - Number(b.internalDate || 0),
      );
      if (!thread.id || threadMessages.length === 0) return [];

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
        getHeader(latestMessage, "Subject")) ||
        "(No subject)";

      const replies: InboxReply[] = threadMessages.map((message) => {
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
      });
      const snippet = thread.snippet || latestMessage.snippet || "";
      return [{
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
        replyTarget: {
          kind: "gmail-dm",
          id: thread.id,
          accountId: context.providerAccountId,
        },
      }];
    });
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
    const thread = await fetchThread(context, target.id);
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
    await gmailRequest(
      `users/me/threads/${encodeURIComponent(threadId)}/modify`,
      context,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ removeLabelIds: ["UNREAD"] }),
      },
    );
  },

  async markUnread(context: AccountContext, threadId: string) {
    await gmailRequest(
      `users/me/threads/${encodeURIComponent(threadId)}/modify`,
      context,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ addLabelIds: ["UNREAD"] }),
      },
    );
  },
};
