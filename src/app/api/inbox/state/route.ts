import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { markConnectedAccountExpired } from "@/lib/connected-accounts";
import { GoogleReconnectRequiredError } from "@/lib/google-token";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { getAccounts } from "@/lib/platforms/accounts";
import {
  GmailQuotaError,
  modifyGmailThread,
  type GmailLabelChanges,
} from "@/lib/platforms/gmail";
import type { PlatformName } from "@/lib/platforms/types";

type MessageRef = {
  platform: PlatformName;
  id: string;
  changes?: GmailLabelChanges;
};

type StateAction = "read" | "unread" | "star" | "unstar" | "done" | "undone" | "replied";

const platforms: PlatformName[] = ["youtube", "facebook", "instagram", "gmail"];

function isMessageRef(value: unknown): value is MessageRef {
  if (!value || typeof value !== "object") return false;
  const ref = value as Record<string, unknown>;
  const changes = ref.changes;
  const validChanges = changes === undefined ||
    (ref.platform === "gmail" &&
      Boolean(changes) &&
      typeof changes === "object" &&
      !Array.isArray(changes) &&
      Object.entries(changes as Record<string, unknown>).every(
        ([key, item]) =>
          ["isRead", "isStarred", "isDone"].includes(key) && typeof item === "boolean",
      ));
  return (
    typeof ref.id === "string" &&
    ref.id.length > 0 &&
    ref.id.length <= 512 &&
    platforms.includes(ref.platform as PlatformName) &&
    validChanges
  );
}

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  let body: { items?: unknown; action?: StateAction };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "The inbox state request was invalid." }, { status: 400 });
  }

  const action = body.action ?? "read";
  if (!["read", "unread", "star", "unstar", "done", "undone", "replied"].includes(action)) {
    return NextResponse.json({ error: "That inbox action is not supported." }, { status: 400 });
  }
  if (
    !Array.isArray(body.items) ||
    body.items.length === 0 ||
    body.items.length > 5000 ||
    !body.items.every(isMessageRef)
  ) {
    return NextResponse.json(
      { error: `Choose valid inbox items to mark as ${action === "unread" ? "unread" : "read"}.` },
      { status: 400 },
    );
  }

  const uniqueItems = [
    ...new Map(
      (body.items as MessageRef[]).map((item) => [
        `${item.platform}:${item.id}`,
        item,
      ]),
    ).values(),
  ];
  const supabase = getSupabaseAdmin();

  for (let offset = 0; offset < uniqueItems.length; offset += 500) {
    const chunk = uniqueItems.slice(offset, offset + 500);
    for (const platform of platforms) {
      const platformItems = chunk.filter((item) => item.platform === platform);
      if (platformItems.length === 0) continue;

      const { data: existingStates, error: lookupError } = await supabase
        .from("inbox_message_state")
        .select("message_id,is_read,is_done,is_starred,is_replied")
        .eq("user_id", session.user.id)
        .eq("platform", platform)
        .in("message_id", platformItems.map((item) => item.id));
      if (lookupError) {
        return NextResponse.json(
          { error: `Could not load inbox status. Run the inbox state SQL migrations. (${lookupError.message})` },
          { status: 503 },
        );
      }

      const existingById = new Map(
        (existingStates ?? []).map((state) => [state.message_id, state]),
      );
      const rows = platformItems.map((item) => {
        const existing = existingById.get(item.id);
        const state = {
          is_read: existing?.is_read ?? false,
          is_done: existing?.is_done ?? false,
          is_starred: existing?.is_starred ?? false,
          is_replied: existing?.is_replied ?? false,
        };
        if (!item.changes && action === "read") state.is_read = true;
        if (!item.changes && action === "unread") state.is_read = false;
        if (!item.changes && action === "star") state.is_starred = true;
        if (!item.changes && action === "unstar") state.is_starred = false;
        if (!item.changes && action === "done") state.is_done = true;
        if (!item.changes && action === "undone") state.is_done = false;
        if (!item.changes && action === "replied") state.is_replied = true;
        if (item.changes?.isRead !== undefined) state.is_read = item.changes.isRead;
        if (item.changes?.isStarred !== undefined) state.is_starred = item.changes.isStarred;
        if (item.changes?.isDone !== undefined) state.is_done = item.changes.isDone;
        return {
          user_id: session.user.id,
          platform: item.platform,
          message_id: item.id,
          ...state,
          updated_at: new Date().toISOString(),
        };
      });

      if (platform === "gmail") {
        let accountForFailure: Awaited<ReturnType<typeof getAccounts>>[number] | undefined;
        try {
          const accounts = await getAccounts(session.user.id, "gmail");
          for (const item of platformItems) {
            if (action === "replied" && !item.changes) continue;
            const separator = item.id.indexOf(":");
            const accountId = separator > 0 ? item.id.slice(0, separator) : "";
            const threadId = separator > 0 ? item.id.slice(separator + 1) : "";
            const account = accounts.find(
              (candidate) => candidate.providerAccountId === accountId,
            );
            if (!account || !threadId) {
              throw new Error("The Gmail thread account could not be identified.");
            }
            const changes: GmailLabelChanges = item.changes ?? {
              ...(action === "read" ? { isRead: true } : {}),
              ...(action === "unread" ? { isRead: false } : {}),
              ...(action === "star" ? { isStarred: true } : {}),
              ...(action === "unstar" ? { isStarred: false } : {}),
              ...(action === "done" ? { isDone: true } : {}),
              ...(action === "undone" ? { isDone: false } : {}),
            };
            if (Object.keys(changes).length === 0) {
              continue;
            }
            accountForFailure = account;
            await modifyGmailThread(account, threadId, changes);
          }
        } catch (error) {
          if (
            error instanceof GoogleReconnectRequiredError &&
            error.tokenExpired &&
            accountForFailure
          ) {
            await markConnectedAccountExpired({
              userId: accountForFailure.userId,
              platform: "gmail",
              providerAccountId: accountForFailure.providerAccountId,
              message: error.message,
            });
          }
          return NextResponse.json(
            {
              error: error instanceof Error
                ? error.message
                : `Could not mark the Gmail thread as ${action === "read" ? "read" : "unread"}.`,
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

      const { error } = await supabase
        .from("inbox_message_state")
        .upsert(rows, { onConflict: "user_id,platform,message_id" });
      if (error) {
        return NextResponse.json(
          { error: `Could not save inbox status. Run the inbox state SQL migrations. (${error.message})` },
          { status: 503 },
        );
      }
    }
  }

  return NextResponse.json({ ok: true });
}
