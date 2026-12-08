import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { getAccounts } from "@/lib/platforms/accounts";
import {
  fetchOpenedGmailThread,
  GmailQuotaError,
} from "@/lib/platforms/gmail";
import { readCachedItems, writeCachedItems } from "@/lib/server-cache";
import type { InboxMessage } from "@/lib/platforms/types";

export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  const searchParams = new URL(request.url).searchParams;
  const accountId = searchParams.get("accountId") ?? "";
  const threadId = searchParams.get("threadId") ?? "";
  const historyId = searchParams.get("historyId") ?? "";
  if (
    !accountId ||
    accountId.length > 512 ||
    !threadId ||
    threadId.length > 512 ||
    !/^\d+$/.test(historyId)
  ) {
    return NextResponse.json({ error: "The Gmail thread identifier is invalid." }, { status: 400 });
  }

  try {
    const accounts = await getAccounts(session.user.id, "gmail");
    const account = accounts.find((item) => item.providerAccountId === accountId);
    if (!account) {
      return NextResponse.json({ error: "The Gmail account could not be found." }, { status: 404 });
    }
    const messageId = `${accountId}:${threadId}`;
    const cachedRows = await readCachedItems<InboxMessage>(
      session.user.id,
      "dms",
      { platform: "gmail", itemId: messageId, limit: 1 },
    );
    const cachedMessage = cachedRows[0]?.item.data;
    const message = cachedMessage?.gmailHistoryId === historyId &&
      cachedMessage.replies !== undefined
      ? cachedMessage
      : await fetchOpenedGmailThread(account, threadId, historyId);
    if (
      message === cachedMessage &&
      process.env.NODE_ENV === "development"
    ) {
      console.info(`[Gmail] opened thread ${threadId}: 0 API calls (cached)`);
    }
    if (message !== cachedMessage) {
      await writeCachedItems(session.user.id, "gmail", "dms", [{
        id: message.id,
        sortTime: message.time,
        data: message,
      }]);
    }
    return NextResponse.json(
      { message },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Could not load this Gmail thread.",
        ...(error instanceof GmailQuotaError
          ? {
              quotaError: true,
              notice: "Gmail is busy. Showing saved mail. Try again in a minute.",
              quotaCooldownUntil: error.cooldownUntil,
              details: error.message,
            }
          : {}),
      },
      { status: 502 },
    );
  }
}
