import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { getServerSession } from "next-auth";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { saveConnectedAccount } from "@/lib/connected-accounts";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

type TikTokOAuthState = {
  provider: "tiktok";
  userId: string;
  nonce: string;
  expiresAt: number;
};

type TikTokTokenResponse = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  refresh_expires_in?: number;
  open_id?: string;
  scope?: string;
  error?: string;
  error_description?: string;
};

type ValidTikTokToken = {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  refreshExpiresIn?: number;
  openId: string;
  scope?: string;
};

const stateCookie = "social-inbox-connect-tiktok";
const verifierCookie = "social-inbox-connect-tiktok-pkce";
const requestedScopes = "user.info.basic,user.info.stats,video.list,video.publish";

function parseTikTokScopes(scopes: string | undefined) {
  return scopes?.split(/[,\s]+/).map((scope) => scope.trim()).filter(Boolean) ?? [];
}

function getSecret() {
  const secret = process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error("NEXTAUTH_SECRET is required to connect TikTok.");
  return secret;
}

function getBaseUrl(request: NextRequest) {
  return process.env.NEXTAUTH_URL || request.nextUrl.origin;
}

function getCallbackUrl(baseUrl: string) {
  return new URL("/api/connect/tiktok/callback", baseUrl).toString();
}

function signState(state: TikTokOAuthState) {
  const payload = Buffer.from(JSON.stringify(state)).toString("base64url");
  const signature = createHmac("sha256", getSecret()).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

function verifyState(value: string): TikTokOAuthState | null {
  const [payload, signature] = value.split(".");
  if (!payload || !signature) return null;
  const expected = createHmac("sha256", getSecret()).update(payload).digest();
  let actual: Buffer;
  try {
    actual = Buffer.from(signature, "base64url");
  } catch {
    return null;
  }
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;

  try {
    const state = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as TikTokOAuthState;
    if (
      state.provider !== "tiktok" ||
      typeof state.userId !== "string" ||
      typeof state.nonce !== "string" ||
      typeof state.expiresAt !== "number" ||
      state.expiresAt < Date.now()
    ) {
      return null;
    }
    return state;
  } catch {
    return null;
  }
}

function safeErrorMessage(error: unknown) {
  const message = error instanceof Error
    ? error.message
    : typeof error === "string"
      ? error
      : "Unknown TikTok connection error.";
  return message.replace(/https?:\/\/\S+/g, "[URL]").slice(0, 300);
}

function redirectToSettings(baseUrl: string, error: string) {
  const url = new URL("/settings", baseUrl);
  url.searchParams.set("connectionError", `TikTok: ${safeErrorMessage(error)}`);
  return NextResponse.redirect(url);
}

function redirectToProfile(baseUrl: string, error: string) {
  const url = new URL("/profile#profile-connections", baseUrl);
  url.searchParams.set("connectionError", `TikTok: ${safeErrorMessage(error)}`);
  return NextResponse.redirect(url);
}

function clearCookies(response: NextResponse, baseUrl: string) {
  const options = {
    httpOnly: true,
    secure: new URL(baseUrl).protocol === "https:",
    sameSite: "lax" as const,
    path: "/api/connect",
    maxAge: 0,
  };
  response.cookies.set(stateCookie, "", options);
  response.cookies.set(verifierCookie, "", options);
  return response;
}

export async function beginTikTokConnection(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Please sign in before connecting TikTok." }, { status: 401 });
  }

  const baseUrl = getBaseUrl(request);
  const clientKey = process.env.TIKTOK_CLIENT_KEY;
  if (!clientKey || !process.env.TIKTOK_CLIENT_SECRET) {
    return redirectToProfile(
      baseUrl,
      "OAuth credentials are missing. Set TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET, then restart the app.",
    );
  }

  const nonce = randomBytes(32).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const state: TikTokOAuthState = {
    provider: "tiktok",
    userId: session.user.id,
    nonce,
    expiresAt: Date.now() + 10 * 60 * 1000,
  };
  const authorizationUrl = new URL("https://www.tiktok.com/v2/auth/authorize/");
  console.info("[tiktok-oauth] requested scopes", { scopes: requestedScopes });
  authorizationUrl.search = new URLSearchParams({
    client_key: clientKey,
    response_type: "code",
    scope: requestedScopes,
    redirect_uri: getCallbackUrl(baseUrl),
    state: nonce,
    code_challenge: challenge,
    code_challenge_method: "S256",
  }).toString();

  const response = NextResponse.redirect(authorizationUrl);
  const cookieOptions = {
    httpOnly: true,
    secure: new URL(baseUrl).protocol === "https:",
    sameSite: "lax" as const,
    path: "/api/connect",
    maxAge: 10 * 60,
  };
  response.cookies.set(stateCookie, signState(state), cookieOptions);
  response.cookies.set(verifierCookie, verifier, cookieOptions);
  return response;
}

async function exchangeCode(
  code: string,
  verifier: string,
  callbackUrl: string,
): Promise<ValidTikTokToken> {
  const response = await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_key: process.env.TIKTOK_CLIENT_KEY || "",
      client_secret: process.env.TIKTOK_CLIENT_SECRET || "",
      code,
      grant_type: "authorization_code",
      redirect_uri: callbackUrl,
      code_verifier: verifier,
    }),
    cache: "no-store",
  });
  let token: TikTokTokenResponse;
  try {
    token = await response.json() as TikTokTokenResponse;
  } catch {
    throw new Error(`TikTok token exchange returned invalid JSON (HTTP ${response.status}).`);
  }
  const accessToken = token.access_token;
  const refreshToken = token.refresh_token;
  const expiresIn = token.expires_in;
  const openId = token.open_id;
  if (
    !response.ok ||
    typeof accessToken !== "string" ||
    typeof refreshToken !== "string" ||
    typeof openId !== "string" ||
    typeof expiresIn !== "number" ||
    !Number.isFinite(expiresIn) ||
    expiresIn <= 0
  ) {
    const detail = token.error_description || token.error || "TikTok returned an incomplete token response.";
    throw new Error(`TikTok token exchange failed (HTTP ${response.status}): ${detail}`);
  }
  return {
    accessToken,
    refreshToken,
    expiresIn,
    refreshExpiresIn: token.refresh_expires_in,
    openId,
    scope: token.scope,
  };
}

export async function completeTikTokConnection(request: NextRequest) {
  const baseUrl = getBaseUrl(request);
  const signedState = request.cookies.get(stateCookie)?.value;
  const state = signedState ? verifyState(signedState) : null;
  const returnedState = request.nextUrl.searchParams.get("state");
  const stateValid = Boolean(state && state.nonce === returnedState);
  const verifier = request.cookies.get(verifierCookie)?.value;
  const finishWithError = (message: string) => {
    const response = redirectToSettings(baseUrl, message);
    return clearCookies(response, baseUrl);
  };

  if (!stateValid || !state) {
    return finishWithError("Connection expired or invalid. Please try again.");
  }
  if (!verifier) {
    return finishWithError("The TikTok PKCE verifier is missing. Please try again.");
  }

  const session = await getServerSession(authOptions);
  if (!session?.user?.id || session.user.id !== state.userId) {
    return finishWithError("Your sign-in changed. Please start the TikTok connection again.");
  }

  const providerError = request.nextUrl.searchParams.get("error");
  if (providerError) {
    return finishWithError(
      request.nextUrl.searchParams.get("error_description") || providerError,
    );
  }
  const code = request.nextUrl.searchParams.get("code");
  if (!code) {
    return finishWithError("TikTok did not return an authorization code.");
  }

  try {
    const token = await exchangeCode(code, verifier, getCallbackUrl(baseUrl));
    const grantedScopes = parseTikTokScopes(token.scope);
    console.info("[tiktok-oauth] granted scopes", { scopes: grantedScopes });
    const now = Math.floor(Date.now() / 1000);
    const refreshExpiresAt = Number.isFinite(token.refreshExpiresIn) && token.refreshExpiresIn
      ? now + token.refreshExpiresIn
      : undefined;
    await saveConnectedAccount({
      userId: state.userId,
      platform: "tiktok",
      providerAccountId: token.openId,
      accessToken: token.accessToken,
      refreshToken: token.refreshToken,
      expiresAt: now + token.expiresIn,
      scopes: grantedScopes,
      metadata: {
        accountName: "TikTok account",
        ...(refreshExpiresAt ? { refreshTokenExpiresAt: refreshExpiresAt } : {}),
      },
    });

    const { data: savedRow, error: saveCheckError } = await getSupabaseAdmin()
      .from("connected_accounts")
      .select("user_id,access_token_encrypted,refresh_token_encrypted")
      .eq("user_id", state.userId)
      .eq("platform", "tiktok")
      .eq("provider_account_id", token.openId)
      .maybeSingle();
    if (saveCheckError) throw new Error(`Could not verify the saved TikTok account: ${saveCheckError.message}`);
    if (!savedRow?.access_token_encrypted || !savedRow.refresh_token_encrypted) {
      throw new Error("TikTok account tokens were not saved for the current signed-in user.");
    }
    const successUrl = new URL("/settings?connection=tiktok&connected=1", baseUrl);
    return clearCookies(NextResponse.redirect(successUrl), baseUrl);
  } catch (error) {
    const message = safeErrorMessage(error);
    console.error("[tiktok-oauth] callback failed", { message });
    return finishWithError(message);
  }
}
