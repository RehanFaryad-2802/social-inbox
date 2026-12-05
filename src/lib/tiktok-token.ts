import {
  markConnectedAccountExpired,
  updateConnectedAccessToken,
} from "@/lib/connected-accounts";
import type { AccountContext } from "@/lib/platforms/types";

type TikTokTokenResponse = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  refresh_expires_in?: number;
  error?: string;
  error_description?: string;
};

export class TikTokReconnectRequiredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TikTokReconnectRequiredError";
  }
}

async function refreshTikTokToken(context: AccountContext) {
  const clientKey = process.env.TIKTOK_CLIENT_KEY;
  const clientSecret = process.env.TIKTOK_CLIENT_SECRET;
  if (!clientKey || !clientSecret) {
    throw new TikTokReconnectRequiredError("TikTok OAuth credentials are missing.");
  }
  if (!context.refreshToken) {
    const message = "TikTok refresh token is missing. Reconnect TikTok.";
    await markConnectedAccountExpired({
      userId: context.userId,
      platform: "tiktok",
      providerAccountId: context.providerAccountId,
      message,
    });
    throw new TikTokReconnectRequiredError(message);
  }
  const refreshExpiresAt = context.metadata.refreshTokenExpiresAt;
  if (typeof refreshExpiresAt === "number" && refreshExpiresAt <= Math.floor(Date.now() / 1000)) {
    const message = "TikTok refresh token expired. Reconnect TikTok.";
    await markConnectedAccountExpired({
      userId: context.userId,
      platform: "tiktok",
      providerAccountId: context.providerAccountId,
      message,
    });
    throw new TikTokReconnectRequiredError(message);
  }

  const response = await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_key: clientKey,
      client_secret: clientSecret,
      grant_type: "refresh_token",
      refresh_token: context.refreshToken,
    }),
    cache: "no-store",
  });
  let token: TikTokTokenResponse;
  try {
    token = await response.json() as TikTokTokenResponse;
  } catch {
    throw new Error(`TikTok token refresh returned invalid JSON (HTTP ${response.status}).`);
  }

  if (!response.ok || !token.access_token || !token.refresh_token) {
    const detail = token.error_description || token.error || "No error message returned.";
    const message = `TikTok token refresh failed (HTTP ${response.status}): ${detail}`;
    if (token.error === "invalid_grant") {
      await markConnectedAccountExpired({
        userId: context.userId,
        platform: "tiktok",
        providerAccountId: context.providerAccountId,
        message,
      });
      throw new TikTokReconnectRequiredError(`${message}. Reconnect TikTok.`);
    }
    throw new Error(message);
  }

  if (!Number.isFinite(token.expires_in) || !token.expires_in) {
    throw new Error("TikTok token refresh did not include a valid expires_in value.");
  }
  const expiresAt = Math.floor(Date.now() / 1000) + token.expires_in;
  const now = Math.floor(Date.now() / 1000);
  const refreshToken = token.refresh_token;
  await updateConnectedAccessToken({
    userId: context.userId,
    platform: "tiktok",
    providerAccountId: context.providerAccountId,
    accessToken: token.access_token,
    refreshToken,
    expiresAt,
    ...(Number.isFinite(token.refresh_expires_in) && token.refresh_expires_in
      ? { metadata: { refreshTokenExpiresAt: now + token.refresh_expires_in } }
      : {}),
  });
  context.accessToken = token.access_token;
  context.refreshToken = refreshToken;
  context.expiresAt = expiresAt;
}

export async function getTikTokAccessToken(context: AccountContext) {
  if (context.metadata.tokenStatus === "expired") {
    const message = typeof context.metadata.tokenErrorMessage === "string"
      ? context.metadata.tokenErrorMessage
      : "TikTok authorization expired. Reconnect TikTok.";
    throw new TikTokReconnectRequiredError(message);
  }
  const expiresSoon =
    context.expiresAt !== undefined &&
    context.expiresAt <= Math.floor(Date.now() / 1000) + 60;
  if (expiresSoon) await refreshTikTokToken(context);
  return context.accessToken;
}
