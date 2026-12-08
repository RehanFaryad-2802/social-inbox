import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { getServerSession } from "next-auth";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import {
  deleteConnectedAccount,
  deleteOtherInstagramConnections,
  saveConnectedAccount,
} from "@/lib/connected-accounts";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

type Provider = "google" | "facebook";

type OAuthState = {
  provider: Provider;
  connectedPlatform?: "google" | "gmail";
  userId: string;
  nonce: string;
  expiresAt: number;
};

const googleAccountErrorMessage = "This Google account can't use this service. Try your personal Gmail account.";
const stateCookieName = (provider: Provider) => `social-inbox-connect-${provider}`;

function getSecret() {
  const secret = process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error("NEXTAUTH_SECRET is required to connect accounts.");
  return secret;
}

function signState(state: OAuthState) {
  const payload = Buffer.from(JSON.stringify(state)).toString("base64url");
  const signature = createHmac("sha256", getSecret()).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

function verifyState(value: string): OAuthState | null {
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
    const state = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as OAuthState;
    if (
      (state.provider !== "google" && state.provider !== "facebook") ||
      (state.connectedPlatform !== undefined &&
        state.connectedPlatform !== "google" &&
        state.connectedPlatform !== "gmail") ||
      (state.connectedPlatform === "gmail" && state.provider !== "google") ||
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

function getBaseUrl(request: NextRequest) {
  const requestOrigin = request.nextUrl.origin;
  if (
    requestOrigin === "http://localhost:3000" ||
    requestOrigin === "https://social-inbox-ashen.vercel.app"
  ) {
    return requestOrigin;
  }
  return process.env.NEXTAUTH_URL || request.nextUrl.origin;
}

function getCallbackUrl(provider: Provider, baseUrl: string) {
  return new URL(`/api/connect/${provider}/callback`, baseUrl).toString();
}

function userHash(userId: string) {
  return createHash("sha256").update(userId).digest("hex").slice(0, 12);
}

function safeErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : "Unknown connection error.";
  return message.replace(/https?:\/\/\S+/g, "[URL]").slice(0, 300);
}

export async function beginOAuthConnection(request: NextRequest, provider: Provider) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Please sign in before connecting an account." }, { status: 401 });
  }

  const baseUrl = getBaseUrl(request);
  const requestedPlatform = request.nextUrl.searchParams.get("platform");
  if (requestedPlatform && (provider !== "google" || requestedPlatform !== "gmail")) {
    return NextResponse.json({ error: "That Google account type is not supported." }, { status: 400 });
  }
  const connectedPlatform = provider === "google"
    ? requestedPlatform === "gmail" ? "gmail" : "google"
    : undefined;
  const nonce = randomBytes(32).toString("base64url");
  const state: OAuthState = {
    provider,
    connectedPlatform,
    userId: session.user.id,
    nonce,
    expiresAt: Date.now() + 10 * 60 * 1000,
  };
  const callbackUrl = getCallbackUrl(provider, baseUrl);
  if (provider === "facebook") {
    const expectedCallbackUrls = [
      "http://localhost:3000/api/connect/facebook/callback",
      "https://social-inbox-ashen.vercel.app/api/connect/facebook/callback",
    ];
    console.info("[oauth-connect:facebook] redirect URI", {
      callbackUrl,
      matchesSupportedOrigin: expectedCallbackUrls.includes(callbackUrl),
    });
  }

  const authorizationUrl =
    provider === "google"
      ? new URL("https://accounts.google.com/o/oauth2/v2/auth")
      : new URL(
          `https://www.facebook.com/${process.env.META_GRAPH_VERSION || "v23.0"}/dialog/oauth`,
        );

  authorizationUrl.searchParams.set(
    "client_id",
    provider === "google"
      ? process.env.GOOGLE_CLIENT_ID || ""
      : process.env.FACEBOOK_APP_ID || "",
  );
  authorizationUrl.searchParams.set("redirect_uri", callbackUrl);
  authorizationUrl.searchParams.set("response_type", "code");
  authorizationUrl.searchParams.set("state", nonce);

  if (provider === "google") {
    if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
      if (connectedPlatform === "gmail") {
        const profileUrl = new URL("/profile", baseUrl);
        profileUrl.searchParams.set("connectionError", "Google OAuth credentials are missing.");
        return NextResponse.redirect(profileUrl);
      }
      return NextResponse.json({ error: "Google OAuth credentials are missing." }, { status: 503 });
    }
    const scopes = connectedPlatform === "gmail"
      ? ["openid", "email", "https://www.googleapis.com/auth/gmail.modify"]
      : [
          "openid",
          "email",
          "profile",
          "https://www.googleapis.com/auth/youtube.force-ssl",
          "https://www.googleapis.com/auth/youtube.upload",
        ];
    authorizationUrl.searchParams.set("scope", scopes.join(" "));
    authorizationUrl.searchParams.set("access_type", "offline");
    authorizationUrl.searchParams.set("prompt", "consent");
  } else {
    if (!process.env.FACEBOOK_APP_ID || !process.env.FACEBOOK_APP_SECRET) {
      return NextResponse.json({ error: "Facebook OAuth credentials are missing." }, { status: 503 });
    }
    authorizationUrl.searchParams.set(
      "scope",
      [
        "pages_show_list",
        "pages_manage_posts",
        "pages_read_engagement",
        "pages_read_user_content",
        "pages_manage_engagement",
        "pages_manage_metadata",
        "pages_messaging",
        "business_management",
        "instagram_basic",
        "instagram_content_publish",
        "instagram_manage_comments",
        "instagram_manage_messages",
      ].join(","),
    );
    authorizationUrl.searchParams.set("auth_type", "rerequest");
  }

  const response = NextResponse.redirect(authorizationUrl);
  response.cookies.set(stateCookieName(provider), signState(state), {
    httpOnly: true,
    secure: new URL(baseUrl).protocol === "https:",
    sameSite: "lax",
    path: "/api/connect",
    maxAge: 10 * 60,
  });
  return response;
}

async function exchangeCode(
  provider: Provider,
  code: string,
  callbackUrl: string,
): Promise<{
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
  scopes: string[];
  providerAccountId: string;
  accountName: string;
  accountEmail?: string;
  instagramAccountName?: string;
  instagramAccountId?: string;
}> {
  if (provider === "google") {
    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID || "",
        client_secret: process.env.GOOGLE_CLIENT_SECRET || "",
        redirect_uri: callbackUrl,
        grant_type: "authorization_code",
      }),
      cache: "no-store",
    });
    const token = await response.json();
    if (!response.ok || !token.access_token) {
      throw new Error(token.error_description || "Google could not connect this account.");
    }

    const profileResponse = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
      headers: { Authorization: `Bearer ${token.access_token}` },
      cache: "no-store",
    });
    const profile = await profileResponse.json();
    if (!profileResponse.ok || !profile.id) {
      throw new Error("Google connected, but the account profile could not be read.");
    }

    return {
      accessToken: token.access_token,
      refreshToken: token.refresh_token,
      expiresAt: token.expires_in
        ? Math.floor(Date.now() / 1000) + token.expires_in
        : undefined,
      scopes: typeof token.scope === "string" ? token.scope.split(/\s+/).filter(Boolean) : [],
      providerAccountId: String(profile.id),
      accountName: profile.name || profile.email || "Google account",
      accountEmail: typeof profile.email === "string" ? profile.email : undefined,
    };
  }

  const graphVersion = process.env.META_GRAPH_VERSION || "v23.0";
  const tokenUrl = new URL(`https://graph.facebook.com/${graphVersion}/oauth/access_token`);
  tokenUrl.search = new URLSearchParams({
    client_id: process.env.FACEBOOK_APP_ID || "",
    client_secret: process.env.FACEBOOK_APP_SECRET || "",
    redirect_uri: callbackUrl,
    code,
  }).toString();
  const tokenResponse = await fetch(tokenUrl, { cache: "no-store" });
  const token = await tokenResponse.json();
  console.info("[oauth-connect:facebook] token exchange", { status: tokenResponse.status });
  if (!tokenResponse.ok || !token.access_token) {
    throw new Error(token.error?.message || "Facebook could not connect this account.");
  }

  const profileUrl = new URL(`https://graph.facebook.com/${graphVersion}/me`);
  profileUrl.search = new URLSearchParams({
    fields: "id,email,name",
    access_token: token.access_token,
  }).toString();
  const profileResponse = await fetch(profileUrl, { cache: "no-store" });
  const profile = await profileResponse.json();
  console.info("[oauth-connect:facebook] profile lookup", { status: profileResponse.status });
  if (!profileResponse.ok || !profile.id) {
    throw new Error(profile.error?.message || "Facebook connected, but the profile could not be read.");
  }

  const permissionsUrl = new URL(`https://graph.facebook.com/${graphVersion}/me/permissions`);
  permissionsUrl.searchParams.set("access_token", token.access_token);
  const permissionsResponse = await fetch(permissionsUrl, { cache: "no-store" });
  const permissions = await permissionsResponse.json();
  console.info("[oauth-connect:facebook] permissions lookup", {
    status: permissionsResponse.status,
    pagesShowListGranted: (permissions.data ?? []).some(
      (permission: { permission?: string; status?: string }) =>
        permission.permission === "pages_show_list" && permission.status === "granted",
    ),
  });
  if (!permissionsResponse.ok) {
    throw new Error(
      permissions.error?.message || "Facebook connected, but permissions could not be confirmed.",
    );
  }

  const pagesUrl = new URL(`https://graph.facebook.com/${graphVersion}/me/accounts`);
  pagesUrl.search = new URLSearchParams({
    fields: "id,name,tasks,access_token,instagram_business_account{id,username,name}",
    access_token: token.access_token,
  }).toString();
  const pagesResponse = await fetch(pagesUrl, { cache: "no-store" });
  const pages = await pagesResponse.json();
  console.info("[oauth-connect:facebook] /me/accounts", {
    status: pagesResponse.status,
    pageCount: pages.data?.length ?? 0,
    pages: (pages.data ?? []).map(
      (page: { name?: string; tasks?: string[] }) => ({
        name: page.name || "(unnamed Page)",
        tasks: page.tasks || [],
      }),
    ),
    error: pages.error?.message,
  });

  return {
    accessToken: token.access_token,
    expiresAt: token.expires_in
      ? Math.floor(Date.now() / 1000) + token.expires_in
      : undefined,
    scopes: (permissions.data ?? [])
      .filter((permission: { status?: string }) => permission.status === "granted")
      .map((permission: { permission: string }) => permission.permission),
    providerAccountId: String(profile.id),
    accountName:
      (pages.data ?? []).map((page: { name?: string }) => page.name).filter(Boolean).join(", ") ||
      profile.name ||
      "Facebook account",
    instagramAccountName: (pages.data ?? [])
      .map(
        (page: {
          instagram_business_account?: { username?: string; name?: string };
        }) =>
          page.instagram_business_account?.username ||
          page.instagram_business_account?.name,
      )
      .find(Boolean),
    instagramAccountId: (pages.data ?? [])
      .map(
        (page: { instagram_business_account?: { id?: string } }) =>
          page.instagram_business_account?.id,
      )
      .find(Boolean),
  };
}

export async function completeOAuthConnection(request: NextRequest, provider: Provider) {
  const baseUrl = getBaseUrl(request);
  const cookieName = stateCookieName(provider);
  const stateCookie = request.cookies.get(cookieName)?.value;
  const state = stateCookie ? verifyState(stateCookie) : null;
  const stateFromProvider = request.nextUrl.searchParams.get("state");

  const clearCookie = (response: NextResponse) => {
    response.cookies.set(cookieName, "", {
      httpOnly: true,
      secure: new URL(baseUrl).protocol === "https:",
      sameSite: "lax",
      path: "/api/connect",
      maxAge: 0,
    });
    return response;
  };
  const callbackError = (message: string, status: number) => {
    if (provider === "google") {
      const profileUrl = new URL("/profile", baseUrl);
      profileUrl.searchParams.set("connectionError", googleAccountErrorMessage);
      profileUrl.searchParams.set("connectionErrorDetails", safeErrorMessage(message));
      return clearCookie(NextResponse.redirect(profileUrl));
    }
    return clearCookie(NextResponse.json({ error: message }, { status }));
  };

  if (!state || state.provider !== provider || state.nonce !== stateFromProvider) {
    console.error("[oauth-connect] invalid state", { provider, stateValid: Boolean(state) });
    return clearCookie(
      NextResponse.json({ error: "Connection expired or invalid. Please try again." }, { status: 400 }),
    );
  }

  const session = await getServerSession(authOptions);
  if (!session?.user?.id || session.user.id !== state.userId) {
    console.error("[oauth-connect] session mismatch", {
      provider,
      sessionUserHash: session?.user?.id ? userHash(session.user.id) : null,
      stateUserHash: userHash(state.userId),
      matches: false,
    });
    return callbackError("Your sign-in changed. Please start the connection again.", 401);
  }
  console.info("[oauth-connect] session ownership", {
    provider,
    sessionUserHash: userHash(session.user.id),
    stateUserHash: userHash(state.userId),
    matches: true,
  });

  const providerError = request.nextUrl.searchParams.get("error");
  if (providerError) {
    console.error("[oauth-connect] provider denied connection", {
      provider,
      message: safeErrorMessage(
        request.nextUrl.searchParams.get("error_description") || providerError,
      ),
    });
    const providerErrorDetails = [
      providerError,
      request.nextUrl.searchParams.get("error_description"),
    ].filter(Boolean).join(": ");
    return callbackError(
      safeErrorMessage(
        providerErrorDetails || "The provider denied access.",
      ),
      400,
    );
  }

  const code = request.nextUrl.searchParams.get("code");
  if (!code) {
    return callbackError("The provider did not return an authorization code.", 400);
  }

  try {
    const account = await exchangeCode(provider, code, getCallbackUrl(provider, baseUrl));
    const savedPlatform = state.connectedPlatform || provider;
    if (
      savedPlatform === "gmail" &&
      !account.scopes.includes("https://www.googleapis.com/auth/gmail.modify")
    ) {
      throw new Error("Google did not grant the Gmail modify permission. Reconnect Gmail and approve it.");
    }
    await saveConnectedAccount({
      userId: state.userId,
      platform: savedPlatform,
      providerAccountId: account.providerAccountId,
      accessToken: account.accessToken,
      refreshToken: account.refreshToken,
      expiresAt: account.expiresAt,
      scopes: account.scopes,
      metadata: {
        accountName:
          savedPlatform === "gmail"
            ? account.accountEmail || account.accountName
            : account.accountName,
        ...(account.accountEmail ? { accountEmail: account.accountEmail } : {}),
      },
    });

    if (provider === "facebook") {
      if (account.instagramAccountId) {
        await saveConnectedAccount({
          userId: state.userId,
          platform: "instagram",
          providerAccountId: account.providerAccountId,
          accessToken: account.accessToken,
          expiresAt: account.expiresAt,
          scopes: account.scopes,
          metadata: {
            accountName: account.instagramAccountName || "Instagram account",
            instagramAccountId: account.instagramAccountId,
            authMethod: "facebook_login",
          },
        });
        await deleteOtherInstagramConnections(
          state.userId,
          account.providerAccountId,
        );
      } else {
        await deleteConnectedAccount(state.userId, "instagram");
      }
    }
    const supabase = getSupabaseAdmin();
    const { data: savedRow, error: saveCheckError } = await supabase
      .from("connected_accounts")
      .select("user_id")
      .eq("user_id", state.userId)
      .eq("platform", savedPlatform)
      .eq("provider_account_id", account.providerAccountId)
      .maybeSingle();
    if (saveCheckError) throw new Error(`Could not verify the saved account: ${saveCheckError.message}`);

    console.info("[oauth-connect] account storage check", {
      provider,
      sessionUserHash: userHash(session.user.id),
      savedUserHash: savedRow?.user_id ? userHash(savedRow.user_id) : null,
      savedForCurrentUser: savedRow?.user_id === session.user.id,
    });
    if (!savedRow || savedRow.user_id !== session.user.id) {
      throw new Error("The connected account was not saved for the current signed-in user.");
    }

    return clearCookie(
      NextResponse.redirect(
        new URL(savedPlatform === "gmail" ? "/profile#profile-connections" : "/", baseUrl),
      ),
    );
  } catch (error) {
    console.error("[oauth-connect] callback failed", {
      provider,
      message: safeErrorMessage(error),
    });
    return callbackError(safeErrorMessage(error), 502);
  }
}
