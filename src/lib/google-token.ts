import { updateConnectedAccessToken } from "@/lib/connected-accounts";
import type { AccountContext } from "@/lib/platforms/types";

export class GoogleReconnectRequiredError extends Error {
  constructor() {
    super("Google could not refresh YouTube access. Reconnect YouTube to continue.");
    this.name = "GoogleReconnectRequiredError";
  }
}

async function refreshGoogleToken(context: AccountContext) {
  if (!context.refreshToken || !process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    throw new GoogleReconnectRequiredError();
  }

  let response: Response;
  try {
    response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: process.env.GOOGLE_CLIENT_ID,
        client_secret: process.env.GOOGLE_CLIENT_SECRET,
        refresh_token: context.refreshToken,
        grant_type: "refresh_token",
      }),
      cache: "no-store",
    });
  } catch {
    throw new GoogleReconnectRequiredError();
  }

  let token: { access_token?: string; refresh_token?: string; expires_in?: number };
  try {
    token = await response.json();
  } catch {
    throw new GoogleReconnectRequiredError();
  }
  if (!response.ok || !token.access_token) {
    throw new GoogleReconnectRequiredError();
  }

  const expiresAt = Math.floor(Date.now() / 1000) + (token.expires_in || 3600);
  await updateConnectedAccessToken({
    userId: context.userId,
    platform: "google",
    providerAccountId: context.providerAccountId,
    accessToken: token.access_token,
    refreshToken: token.refresh_token,
    expiresAt,
  });
  context.accessToken = token.access_token;
  context.refreshToken = token.refresh_token || context.refreshToken;
  context.expiresAt = expiresAt;
}

export async function getGoogleAccessToken(context: AccountContext, forceRefresh = false) {
  const expiresSoon =
    context.expiresAt !== undefined && context.expiresAt <= Math.floor(Date.now() / 1000) + 60;
  if (forceRefresh || expiresSoon) {
    await refreshGoogleToken(context);
  }
  return context.accessToken;
}
