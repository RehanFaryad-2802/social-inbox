import { updateConnectedAccessToken } from "@/lib/connected-accounts";
import type { AccountContext } from "@/lib/platforms/types";

type GoogleAccountPlatform = "google" | "gmail";

export class GoogleReconnectRequiredError extends Error {
  readonly tokenExpired: boolean;

  constructor(
    readonly accountPlatform: GoogleAccountPlatform,
    tokenExpired = true,
  ) {
    super(
      accountPlatform === "gmail"
        ? "Gmail access token expired. Reconnect Gmail to continue."
        : "Google could not refresh YouTube access. Reconnect YouTube to continue.",
    );
    this.name = "GoogleReconnectRequiredError";
    this.tokenExpired = tokenExpired;
  }
}

async function refreshGoogleToken(
  context: AccountContext,
  accountPlatform: GoogleAccountPlatform,
) {
  if (!context.refreshToken) {
    throw new GoogleReconnectRequiredError(accountPlatform);
  }
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    throw new GoogleReconnectRequiredError(accountPlatform, false);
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
  } catch (error) {
    throw new Error(
      `Could not reach Google to refresh ${accountPlatform === "gmail" ? "Gmail" : "YouTube"} access. ${
        error instanceof Error ? error.message : "Check the server connection and try again."
      }`,
    );
  }

  let token: {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  };
  try {
    token = await response.json();
  } catch {
    throw new Error(`Google returned an invalid ${accountPlatform} token response.`);
  }
  if (token.error === "invalid_grant") {
    throw new GoogleReconnectRequiredError(accountPlatform);
  }
  if (!response.ok || !token.access_token) {
    throw new Error(
      token.error_description ||
        `Google could not refresh ${accountPlatform === "gmail" ? "Gmail" : "YouTube"} access.`,
    );
  }

  const expiresAt = Math.floor(Date.now() / 1000) + (token.expires_in || 3600);
  await updateConnectedAccessToken({
    userId: context.userId,
    platform: accountPlatform,
    providerAccountId: context.providerAccountId,
    accessToken: token.access_token,
    refreshToken: token.refresh_token,
    expiresAt,
  });
  context.accessToken = token.access_token;
  context.refreshToken = token.refresh_token || context.refreshToken;
  context.expiresAt = expiresAt;
}

export async function getGoogleAccessToken(
  context: AccountContext,
  forceRefresh = false,
  accountPlatform: GoogleAccountPlatform = "google",
) {
  const expiresSoon =
    context.expiresAt !== undefined && context.expiresAt <= Math.floor(Date.now() / 1000) + 60;
  if (forceRefresh || expiresSoon) {
    await refreshGoogleToken(context, accountPlatform);
  }
  return context.accessToken;
}
