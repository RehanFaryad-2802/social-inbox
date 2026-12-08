import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { markConnectedAccountExpired } from "@/lib/connected-accounts";
import { GoogleReconnectRequiredError } from "@/lib/google-token";
import { getAccounts } from "@/lib/platforms/accounts";
import { platforms } from "@/lib/platforms/index";
import { GmailQuotaError } from "@/lib/platforms/gmail";
import type { InboxMessage, PlatformName } from "@/lib/platforms/types";
import { getNoticeById } from "@/lib/notices";

const validPlatforms: PlatformName[] = ["youtube", "facebook", "instagram", "gmail"];

function providerFor(platform: PlatformName) {
  if (platform === "youtube") return "google";
  return platform;
}

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  let body: { message?: InboxMessage; text?: string; lastIncomingTime?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "The reply request was invalid." }, { status: 400 });
  }

  const message = body.message;
  const text = body.text?.trim();

  if (!message || !validPlatforms.includes(message.platform) || !text) {
    return NextResponse.json(
      { error: "Choose a message and enter a reply." },
      { status: 400 },
    );
  }
  if (text.length > 2000) {
    return NextResponse.json(
      { error: "Keep the reply under 2000 characters." },
      { status: 400 },
    );
  }
  if (!message.replyTarget) {
    return NextResponse.json(
      { error: "This message has no reply target." },
      { status: 400 },
    );
  }
  const isMetaDirectMessage =
    message.type === "dm" &&
    (message.platform === "facebook" || message.platform === "instagram");
  if (isMetaDirectMessage) {
    const lastIncomingTime = typeof body.lastIncomingTime === "string"
      ? Date.parse(body.lastIncomingTime)
      : Number.NaN;
    if (!Number.isFinite(lastIncomingTime) || Date.now() - lastIncomingTime >= 24 * 60 * 60 * 1000) {
      return NextResponse.json(
        {
          error: getNoticeById(
            message.platform === "instagram"
              ? "instagram-reply-window"
              : "messenger-reply-window",
          ).message,
        },
        { status: 403 },
      );
    }
  }

  try {
    const accounts = await getAccounts(session.user.id, providerFor(message.platform));
    if (accounts.length === 0) {
      return NextResponse.json(
        { error: `Connect ${message.platform} before replying.` },
        { status: 409 },
      );
    }

    let lastError: unknown;
    for (const account of accounts) {
      try {
        const reply = await platforms[message.platform].reply(account, message, text);
        return NextResponse.json({ ok: true, reply });
      } catch (error) {
        lastError = error;
        if (
          message.platform === "gmail" &&
          error instanceof GoogleReconnectRequiredError &&
          error.tokenExpired
        ) {
          await markConnectedAccountExpired({
            userId: account.userId,
            platform: "gmail",
            providerAccountId: account.providerAccountId,
            message: error.message,
          });
        }
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new Error(`The ${message.platform} reply could not be sent.`);
  } catch (error) {
    if (message.platform === "facebook" || message.platform === "instagram") {
      console.error(`Meta ${message.platform} reply failed:`, error);
    }
    return NextResponse.json(
      {
        error:
          message.platform === "facebook" || message.platform === "instagram"
            ? "Couldn't send your message. Meta may not allow this reply right now. Your draft is still here."
            : error instanceof Error
            ? error.message
            : `The ${message.platform} reply could not be sent.`,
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
