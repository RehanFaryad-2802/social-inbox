import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { getAccounts } from "@/lib/platforms/accounts";
import { platforms } from "@/lib/platforms";
import type { InboxMessage, PlatformName } from "@/lib/platforms/types";

const validPlatforms: PlatformName[] = ["youtube", "facebook", "instagram"];
const accountPlatform = {
  youtube: "google",
  facebook: "facebook",
  instagram: "instagram",
  tiktok: "tiktok",
  gmail: "gmail",
} as const;

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }
  let body: { message?: InboxMessage; action?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "The comment action request was invalid." }, { status: 400 });
  }

  const message = body.message;
  const action = body.action;
  const expectedTargetKinds: Partial<Record<PlatformName, string>> = {
    youtube: "youtube-comment",
    facebook: "facebook-comment",
    instagram: "instagram-comment",
  };
  if (
    !message ||
    !validPlatforms.includes(message.platform) ||
    message.type !== "comment" ||
    !message.replyTarget ||
    typeof message.replyTarget.id !== "string" ||
    message.replyTarget.kind !== expectedTargetKinds[message.platform] ||
    !/^[A-Za-z0-9_.-]{1,512}$/.test(message.replyTarget.id) ||
    !["hide", "delete", "like"].includes(action || "")
  ) {
    return NextResponse.json({ error: "Choose a supported comment action." }, { status: 400 });
  }

  const adapter = platforms[message.platform];
  if (!adapter.performCommentAction) {
    return NextResponse.json({ error: "This platform does not support comment actions." }, { status: 501 });
  }
  try {
    const accounts = await getAccounts(session.user.id, accountPlatform[message.platform]);
    if (accounts.length === 0) {
      return NextResponse.json({ error: `Connect ${message.platform} before using comment actions.` }, { status: 409 });
    }
    let lastError: unknown;
    for (const account of accounts) {
      try {
        await adapter.performCommentAction(account, message, action as "hide" | "delete" | "like");
        return NextResponse.json({ ok: true });
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError instanceof Error ? lastError : new Error("The comment action failed.");
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "The comment action failed." },
      { status: 502 },
    );
  }
}
