import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { GoogleReconnectRequiredError } from "@/lib/google-token";
import { getAccounts } from "@/lib/platforms/accounts";
import { platforms } from "@/lib/platforms/index";
import type { InboxMessage, PlatformName } from "@/lib/platforms/types";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

type PlatformError = {
  platform: PlatformName;
  message: string;
  kind?: "notice";
  reconnect?: boolean;
};

function simpleError(error: unknown) {
  if (error instanceof Error) return error.message;
  return "This account could not be loaded.";
}

export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  const userId = session.user.id;
  const commentsOnly = new URL(request.url).searchParams.get("type") === "comments";
  const messages: InboxMessage[] = [];
  const errors: PlatformError[] = [];
  const connected: PlatformName[] = [];
  let stateError: string | undefined;

  const jobs: Array<{
    platform: PlatformName;
    accountPlatform: "google" | "facebook" | "instagram";
  }> = [
    { platform: "youtube", accountPlatform: "google" },
    { platform: "facebook", accountPlatform: "facebook" },
    { platform: "instagram", accountPlatform: "instagram" },
  ];

  await Promise.all(
    jobs.map(async ({ platform, accountPlatform }) => {
      let accounts: Awaited<ReturnType<typeof getAccounts>>;
      try {
        accounts = await getAccounts(userId, accountPlatform);
      } catch (error) {
        errors.push({
          platform,
          message: simpleError(error),
        });
        return;
      }

      if (accounts.length === 0) return;
      connected.push(platform);

      const adapter = platforms[platform];
      for (const account of accounts) {
        if (commentsOnly || !adapter.fetchDirectMessages) {
          try {
            messages.push(...(await adapter.fetchMessages(account)));
          } catch (error) {
            errors.push({
              platform,
              message: simpleError(error),
              reconnect:
                platform === "youtube" && error instanceof GoogleReconnectRequiredError,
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
          errors.push({
            platform,
            message: simpleError(contentResult.reason),
          });
        }
        if (directMessageResult.status === "fulfilled") {
          messages.push(...directMessageResult.value);
        } else {
          errors.push({
            platform,
            message: simpleError(directMessageResult.reason),
            kind: "notice",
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

  try {
    const supabase = getSupabaseAdmin();
    const { data: states, error } = await supabase
      .from("inbox_message_state")
      .select("platform,message_id,is_read,is_done,is_starred,is_replied")
      .eq("user_id", userId);
    if (error) throw error;

    const stateByMessage = new Map(
      (states ?? []).map((state) => [
        `${state.platform}:${state.message_id}`,
        state,
      ]),
    );
    for (const message of messages) {
      const state = stateByMessage.get(`${message.platform}:${message.id}`);
      message.isRead = state?.is_read ?? false;
      message.isDone = state?.is_done ?? false;
      message.isStarred = state?.is_starred ?? false;
      message.isReplied = state?.is_replied ?? false;
    }
  } catch (error) {
    stateError =
      error instanceof Error
        ? `Read status is unavailable. Run the inbox state SQL migration. (${error.message})`
        : "Read status is unavailable. Run the inbox state SQL migration.";
    for (const message of messages) {
      message.isRead = false;
      message.isDone = false;
      message.isStarred = false;
      message.isReplied = false;
    }
  }

  messages.sort((a, b) => {
    const aTime = Date.parse(a.time) || 0;
    const bTime = Date.parse(b.time) || 0;
    return bTime - aTime;
  });

  return NextResponse.json(
    {
      messages,
      connected: [...new Set(connected)],
      errors,
      stateError,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
