import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { deleteConnectedAccount, markConnectedAccountExpired } from "@/lib/connected-accounts";
import { getAccounts } from "@/lib/platforms/accounts";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import type { ConnectionStatus } from "@/lib/platforms/types";
import { MetaGraphApiError } from "@/lib/platforms/meta-api-error";
import { hasFacebookPage } from "@/lib/platforms/facebook";
import { hasInstagramProfessionalAccount } from "@/lib/platforms/instagram";

const connectionPlatforms = ["youtube", "facebook", "instagram", "tiktok", "gmail"] as const;
type ConnectionPlatform = (typeof connectionPlatforms)[number];
const publishingScopes: Partial<Record<ConnectionPlatform, string[]>> = {
  youtube: ["https://www.googleapis.com/auth/youtube.upload"],
  facebook: ["pages_manage_posts", "pages_read_engagement"],
  instagram: ["instagram_basic", "instagram_content_publish", "pages_read_engagement"],
  tiktok: ["video.publish"],
};

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }
  const userId = session.user.id;

  const accountPlatform: Record<ConnectionPlatform, "google" | "facebook" | "instagram" | "tiktok" | "gmail"> = {
    youtube: "google",
    facebook: "facebook",
    instagram: "instagram",
    tiktok: "tiktok",
    gmail: "gmail",
  };
  const results = await Promise.all(
    connectionPlatforms.map(async (platform) => {
      try {
        const accounts = await getAccounts(userId, accountPlatform[platform]);
        const account = accounts[0];
        const missingPublishingScopes = publishingScopes[platform]?.filter(
          (scope) => !account?.scopes.includes(scope),
        ) ?? [];
        const tokenExpired = Boolean(account) && (
          account.metadata.tokenStatus === "expired" ||
          (platform === "gmail" &&
            !account.refreshToken &&
            account.expiresAt !== undefined &&
            account.expiresAt <= Math.floor(Date.now() / 1000)) ||
          (platform === "tiktok" &&
            typeof account.metadata.refreshTokenExpiresAt === "number" &&
            account.metadata.refreshTokenExpiresAt <= Math.floor(Date.now() / 1000)) ||
          ((platform === "facebook" || platform === "instagram") &&
            account.expiresAt !== undefined &&
            account.expiresAt <= Math.floor(Date.now() / 1000))
        );
        let connectionStatus: ConnectionStatus = !account?.accessToken
          ? "not_connected"
          : tokenExpired
            ? "token_expired"
            : "connected";
        let statusMessage = typeof account?.metadata.tokenErrorMessage === "string"
          ? account.metadata.tokenErrorMessage
          : undefined;
        let connectionError: string | undefined;

        if (account?.accessToken && connectionStatus === "connected" &&
          (platform === "facebook" || platform === "instagram")) {
          try {
            const pageAvailable = platform === "facebook"
              ? await hasFacebookPage(account)
              : await hasInstagramProfessionalAccount(account);
            if (!pageAvailable) connectionStatus = "no_page";
          } catch (error) {
            if (
              error instanceof MetaGraphApiError &&
              error.code === 190
            ) {
              connectionStatus = "token_expired";
              statusMessage = error.message;
              try {
                await markConnectedAccountExpired({
                  userId,
                  platform,
                  providerAccountId: account.providerAccountId,
                  message: error.message,
                });
              } catch (persistError) {
                console.error(`Could not persist expired ${platform} token status:`, persistError);
              }
            } else {
              connectionStatus = "unavailable";
              connectionError = error instanceof Error
                ? error.message
                : "Could not check this connection.";
            }
          }
        }

        return {
          platform,
          connected: Boolean(account?.accessToken) &&
            ["connected", "token_expired", "no_page"].includes(connectionStatus),
          status: connectionStatus,
          publishingReady: missingPublishingScopes.length === 0,
          publishingMessage: missingPublishingScopes.length > 0
            ? platform === "youtube"
              ? "Reconnect Google to allow uploads."
              : platform === "facebook" || platform === "instagram"
                ? "Reconnect Facebook to allow posting."
                : "Reconnect TikTok to allow direct posting."
            : undefined,
          statusMessage,
          error: connectionError,
          accountName:
            typeof account?.metadata.accountName === "string"
              ? account.metadata.accountName
              : platform === "youtube"
                ? "YouTube account"
                : platform === "facebook"
                  ? "Facebook account"
                : platform === "instagram"
                  ? "Instagram account"
                : platform === "tiktok"
                  ? "TikTok account"
                  : "Gmail account",
        };
      } catch (error) {
        return {
          platform,
          connected: false,
          status: "unavailable" as const,
          accountName: "",
          error: error instanceof Error ? error.message : "Could not load this connection.",
        };
      }
    }),
  );

  const facebookNeedsPage = results.some(
    (connection) => connection.platform === "facebook" && connection.status === "no_page",
  );
  const connections = facebookNeedsPage
    ? results.map((connection) =>
        connection.platform === "instagram" && connection.status === "not_connected"
          ? { ...connection, status: "no_page" as const }
          : connection,
      )
    : results;

  return NextResponse.json({ connections }, { headers: { "Cache-Control": "no-store" } });
}

export async function DELETE(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  let body: { platform?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Choose a platform to disconnect." }, { status: 400 });
  }

  if (!body.platform || !connectionPlatforms.includes(body.platform as ConnectionPlatform)) {
    return NextResponse.json({ error: "That platform is not supported." }, { status: 400 });
  }

  const accountPlatform =
    body.platform === "youtube"
      ? "google"
      : body.platform as "facebook" | "instagram" | "tiktok" | "gmail";

  try {
    await deleteConnectedAccount(session.user.id, accountPlatform);
    const supabase = getSupabaseAdmin();
    const { error: cacheError } = await supabase
      .from("social_inbox_cache_items")
      .delete()
      .eq("user_id", session.user.id)
      .eq("platform", body.platform);
    if (cacheError) throw new Error(`Disconnected the account, but its cached data could not be removed. (${cacheError.message})`);
    const { error: syncError } = await supabase
      .from("social_inbox_cache_sync")
      .delete()
      .eq("user_id", session.user.id)
      .eq("platform", body.platform);
    if (syncError) throw new Error(`Disconnected the account, but its cache sync data could not be removed. (${syncError.message})`);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not disconnect this platform." },
      { status: 500 },
    );
  }
}
