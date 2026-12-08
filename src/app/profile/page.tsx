"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { Suspense, useCallback, useEffect, useState } from "react";
import {
  ArrowUpRight,
  CheckCircle2,
  Copy,
  Database,
  LoaderCircle,
  MessageCircle,
  MessagesSquare,
  Plus,
  RefreshCw,
  Send,
  Unplug,
} from "lucide-react";
import Avatar from "@/components/avatar";
import AuthButtons from "@/components/auth-buttons";
import PlatformIcon from "@/components/platform-icon";
import NoticeInfo from "@/components/notice-info";
import ErrorDetails from "@/components/error-details";
import SectionPageHeader from "@/components/section-page-header";
import { clearClientCache } from "@/lib/client-cache";
import { findNoticeByMessage } from "@/lib/notices";
import type { InboxMessage, PlatformName, SocialPost } from "@/lib/platforms/types";

type Connection = {
  platform: PlatformName;
  connected: boolean;
  accountName: string;
  status?: "connected" | "token_expired" | "not_connected" | "no_page" | "unavailable";
  statusMessage?: string;
  error?: string;
};

type ProfileStats = {
  posts: number;
  comments: number;
  unread: number;
  dms: number;
  repliedToday: number;
};

type SettingsSummary = {
  cacheStats: { items: number; bytes: number };
  warning?: string;
  error?: string;
};

const platforms: PlatformName[] = ["youtube", "facebook", "instagram", "tiktok", "gmail"];

function ConnectionCallbackError() {
  const searchParams = useSearchParams();
  const message = searchParams.get("connectionError");
  const details = searchParams.get("connectionErrorDetails");
  if (!message) return null;
  return (
    <div role="alert" className="status-banner status-banner-error rounded-lg px-3 py-2 text-sm">
      <p>{message}</p>
      {details && <ErrorDetails message={details} />}
    </div>
  );
}

function isUnread(message: InboxMessage) {
  return !message.isRead && !(message.type === "dm" && message.senderName === "You");
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function ProfilePage() {
  const { data: session, status } = useSession();
  const [connections, setConnections] = useState<Connection[]>([]);
  const [stats, setStats] = useState<ProfileStats | null>(null);
  const [cache, setCache] = useState<SettingsSummary | null>(null);
  const [loadingConnections, setLoadingConnections] = useState(true);
  const [busy, setBusy] = useState<PlatformName | null>(null);
  const [error, setError] = useState("");
  const [copyStatus, setCopyStatus] = useState("");
  const cacheWarningNotice = cache?.warning ? findNoticeByMessage(cache.warning) : undefined;

  const loadConnections = useCallback(async () => {
    setLoadingConnections(true);
    try {
      const response = await fetch("/api/connections", { cache: "no-store" });
      const result = await response.json() as { connections: Connection[]; error?: string };
      if (!response.ok) throw new Error(result.error || "Could not load connections.");
      setConnections(result.connections);
    } finally {
      setLoadingConnections(false);
    }
  }, []);

  useEffect(() => {
    if (status !== "authenticated") return;
    let active = true;

    void Promise.all([
      fetch("/api/posts", { cache: "no-store" }),
      fetch("/api/inbox", { cache: "no-store" }),
      fetch("/api/settings", { cache: "no-store" }),
      fetch("/api/connections", { cache: "no-store" }),
    ])
      .then(async ([postsResponse, inboxResponse, settingsResponse, connectionsResponse]) => {
        const [postsResult, inboxResult, settingsResult, connectionsResult] = await Promise.all([
          postsResponse.json() as Promise<{ posts: SocialPost[]; error?: string }>,
          inboxResponse.json() as Promise<{ messages: InboxMessage[]; error?: string }>,
          settingsResponse.json() as Promise<SettingsSummary>,
          connectionsResponse.json() as Promise<{ connections: Connection[]; error?: string }>,
        ]);
        if (!postsResponse.ok) throw new Error(postsResult.error || "Could not load profile statistics.");
        if (!inboxResponse.ok) throw new Error(inboxResult.error || "Could not load profile statistics.");
        if (!settingsResponse.ok) throw new Error(settingsResult.error || "Could not load cache summary.");
        if (!connectionsResponse.ok) throw new Error(connectionsResult.error || "Could not load connections.");
        if (!active) return;

        const messages = inboxResult.messages;
        const startOfToday = new Date();
        startOfToday.setHours(0, 0, 0, 0);
        setStats({
          posts: postsResult.posts.length,
          comments: messages.filter((message) => message.type === "comment").length,
          unread: messages.filter(isUnread).length,
          dms: messages.filter((message) => message.type === "dm").length,
          repliedToday: messages.filter((message) =>
            message.isReplied && (Date.parse(message.time) || 0) >= startOfToday.getTime(),
          ).length,
        });
        setCache(settingsResult);
        setConnections(connectionsResult.connections);
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load your profile.");
      })
      .finally(() => {
        if (active) setLoadingConnections(false);
      });

    return () => {
      active = false;
    };
  }, [status]);

  async function disconnect(platform: PlatformName) {
    setBusy(platform);
    setError("");
    try {
      const response = await fetch("/api/connections", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ platform }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || `Could not disconnect ${platform}.`);
      setConnections((current) => current.filter((connection) => connection.platform !== platform));
      await loadConnections();
      if (session?.user?.id) await clearClientCache(session.user.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : `Could not disconnect ${platform}.`);
    } finally {
      setBusy(null);
    }
  }

  function connect(platform: PlatformName) {
    const routes: Record<PlatformName, string> = {
      youtube: "/api/connect/google",
      facebook: "/api/connect/facebook",
      instagram: "/api/connect/facebook",
      tiktok: "/api/connect/tiktok",
      gmail: "/api/connect/google?platform=gmail",
    };
    window.location.assign(routes[platform]);
  }

  if (status === "loading") {
    return (
      <main className="profile-page min-h-[100dvh] bg-[var(--background)] pb-[calc(56px+env(safe-area-inset-bottom))] text-[var(--foreground)]">
        <SectionPageHeader title="Profile" />
        <div className="grid min-h-[60vh] place-items-center text-sm text-[var(--muted)]">Loading profile...</div>
      </main>
    );
  }

  if (!session) {
    return (
      <main className="profile-page min-h-[100dvh] bg-[var(--background)] px-4 pb-[calc(56px+env(safe-area-inset-bottom))] text-[var(--foreground)]">
        <SectionPageHeader title="Profile" />
        <section className="app-card mx-auto mt-8 w-full max-w-md p-6">
          <h2 className="text-xl font-bold">Sign in to Social Inbox</h2>
          <p className="mt-2 text-sm text-[var(--muted)]">Sign in to view your account profile and connected platforms.</p>
          <div className="mt-5"><AuthButtons /></div>
        </section>
      </main>
    );
  }

  const name = session.user?.name || "Social Inbox account";
  const image = session.user?.image ?? undefined;
  const statCards = [
    { label: "Posts", value: stats?.posts, icon: MessagesSquare },
    { label: "Comments", value: stats?.comments, icon: MessageCircle },
    { label: "Unread", value: stats?.unread, icon: CheckCircle2 },
    { label: "DMs", value: stats?.dms, icon: Send },
    { label: "Replied today", value: stats?.repliedToday, icon: RefreshCw },
  ];

  return (
    <main className="profile-page min-h-[100dvh] bg-[var(--background)] pb-[calc(56px+env(safe-area-inset-bottom))] text-[var(--foreground)]">
      <SectionPageHeader title="Profile" />
      <div className="mx-auto max-w-5xl space-y-5 px-3 pb-8 sm:px-5">
        <section className="app-card flex min-w-0 items-start gap-4 p-4 sm:p-5">
          <Avatar name={name} src={image} className="h-16 w-16 shrink-0 text-xl" />
          <div className="min-w-0 flex-1">
            <h2 className="break-words text-lg font-bold sm:text-xl">{name}</h2>
            <div className="mt-1 flex min-w-0 items-center gap-2">
              <p className="min-w-0 flex-1 break-all text-sm text-[var(--muted)]">
                {session.user?.email || "No email available"}
              </p>
              {session.user?.email && (
                <button
                  type="button"
                  aria-label="Copy email"
                  title="Copy email"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(session.user?.email ?? "");
                      setCopyStatus("Email copied.");
                    } catch {
                      setCopyStatus("Could not copy email. Check browser clipboard permissions.");
                    }
                  }}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] text-[var(--muted)] hover:bg-[var(--surface-muted)]"
                >
                  <Copy className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
            {copyStatus && <p role="status" className="mt-1 text-xs text-[var(--muted)]">{copyStatus}</p>}
            <Link
              href="/pricing"
              className="mt-3 inline-flex rounded-full border border-[var(--border)] bg-[var(--surface-muted)] px-2.5 py-1 text-xs font-semibold text-[var(--muted)] hover:text-[var(--foreground)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
            >
              Free plan
            </Link>
            <div className="mt-3 flex flex-wrap gap-1.5" aria-label="Connected platforms">
              {platforms.filter((platform) => connections.some((connection) => connection.platform === platform && connection.connected)).length > 0
                ? platforms.filter((platform) => connections.some((connection) => connection.platform === platform && connection.connected)).map((platform) => (
                    <span key={platform} className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] px-2.5 py-1 text-xs font-medium capitalize">
                      <PlatformIcon platform={platform} className="h-3.5 w-3.5" /> {platform}
                    </span>
                  ))
                : <span className="text-xs text-[var(--muted)]">No connected platforms</span>}
            </div>
          </div>
        </section>

        {error && (
          <div role="alert" className="status-banner status-banner-error rounded-lg px-3 py-2 text-sm">
            <p className="break-words">{error}</p>
          </div>
        )}
        <Suspense fallback={null}>
          <ConnectionCallbackError />
        </Suspense>

        <section aria-labelledby="profile-stats">
          <h2 id="profile-stats" className="mb-3 text-base font-bold">Overview</h2>
          <div className="grid grid-cols-2 gap-3">
            {statCards.slice(0, 4).map(({ label, value, icon: Icon }) => (
              <article key={label} className="app-card min-w-0 p-3 sm:p-4">
                <Icon className="h-5 w-5 text-emerald-700" aria-hidden="true" />
                <p className="mt-2 text-xs font-medium text-[var(--muted)]">{label}</p>
                <p className="mt-0.5 text-xl font-bold tabular-nums">{value ?? "—"}</p>
              </article>
            ))}
          </div>
          <article className="app-card mt-3 flex items-center justify-between gap-3 p-3">
            <div className="flex min-w-0 items-center gap-2">
              <RefreshCw className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
              <span className="text-sm font-semibold">Replied today</span>
            </div>
            <span className="text-lg font-bold tabular-nums">{stats?.repliedToday ?? "—"}</span>
          </article>
        </section>

        <section id="profile-connections" aria-labelledby="profile-connections-heading">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h2 id="profile-connections-heading" className="text-base font-bold">Connected accounts</h2>
              <p className="text-sm text-[var(--muted)]">Manage the social accounts linked to this inbox.</p>
            </div>
            <Link href="/profile#profile-connections" className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-emerald-700 hover:underline">
              Manage <ArrowUpRight className="h-4 w-4" />
            </Link>
          </div>
          <div className="app-card divide-y divide-[var(--border)] px-4" aria-busy={loadingConnections}>
            {loadingConnections && connections.length === 0 ? (
              <div role="status" aria-label="Loading connections" className="min-h-[360px]">
                {platforms.map((platform) => (
                  <div key={platform} className="flex min-h-[72px] items-center gap-3 border-b border-[var(--border)] py-4 last:border-b-0">
                    <div className="h-8 w-8 shrink-0 animate-pulse rounded-full bg-[var(--surface-muted)]" />
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="h-4 w-24 animate-pulse rounded bg-[var(--surface-muted)]" />
                      <div className="h-3 w-36 max-w-full animate-pulse rounded bg-[var(--surface-muted)]" />
                    </div>
                    <div className="h-9 w-24 shrink-0 animate-pulse rounded-lg bg-[var(--surface-muted)]" />
                  </div>
                ))}
              </div>
            ) : platforms.map((platform) => {
              const connection = connections.find((item) => item.platform === platform);
              const connected = connection?.connected ?? false;
              const needsReconnect = connection?.status === "token_expired" || connection?.status === "no_page";
              return (
                <div key={platform} className="flex min-w-0 items-center justify-between gap-3 py-4">
                  <div className="flex min-w-0 items-center gap-3">
                    <PlatformIcon platform={platform} />
                    <div className="min-w-0">
                      <p className="font-semibold capitalize">{platform}</p>
                      <p className="truncate text-sm text-[var(--muted)]">
                        {connection?.status === "no_page"
                          ? "Needs a Facebook Page"
                          : connection?.status === "token_expired"
                            ? "Connection expired"
                            : connection?.status === "unavailable"
                              ? "Could not check this connection"
                              : connected
                                ? connection?.accountName
                                : "Not connected"}
                      </p>
                      {(connection?.error || connection?.statusMessage) && (
                        <ErrorDetails message={connection.error || connection.statusMessage || ""} />
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap justify-end gap-2">
                    {(needsReconnect || !connected) && (
                      <button
                        type="button"
                        disabled={busy === platform}
                        onClick={() => connect(platform)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50 sm:text-sm"
                      >
                        {busy === platform ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                        {needsReconnect
                          ? connection?.status === "no_page" ? "Reconnect Facebook" : "Reconnect"
                          : "Connect"}
                      </button>
                    )}
                    {(connected || needsReconnect) && (
                      <button
                        type="button"
                        disabled={busy === platform}
                        onClick={() => {
                          if (window.confirm(`Disconnect ${platform}? You can reconnect it later.`)) {
                            void disconnect(platform);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-2 text-xs font-semibold disabled:opacity-50 sm:text-sm"
                      >
                        {busy === platform ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Unplug className="h-4 w-4" />}
                        Disconnect
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section aria-labelledby="profile-cache">
          <h2 id="profile-cache" className="mb-3 text-lg font-bold">Cache</h2>
          <div className="app-card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              <Database className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
              <div className="min-w-0">
                <p className="font-semibold">Server cache summary</p>
                <p className="break-words text-sm text-[var(--muted)]">
                  {cache
                    ? `${cache.cacheStats.items.toLocaleString()} items · ${formatBytes(cache.cacheStats.bytes)}`
                    : "Loading cache summary..."}
                </p>
                {cache?.warning && (
                  cacheWarningNotice ? (
                    <div className="mt-1">
                      <NoticeInfo noticeId={cacheWarningNotice.id} />
                    </div>
                  ) : (
                    <div className="status-banner status-banner-warning mt-1 rounded-lg px-2 py-1 text-xs">
                      <p>Cache information could not be loaded.</p>
                      <ErrorDetails message={cache.warning} />
                    </div>
                  )
                )}
              </div>
            </div>
            <Link href="/settings" className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-[var(--border)] px-3 py-2 text-sm font-semibold">
              Cache settings <ArrowUpRight className="h-4 w-4" />
            </Link>
          </div>
        </section>

        <section aria-labelledby="profile-legal">
          <h2 id="profile-legal" className="mb-3 text-base font-bold">Links</h2>
          <nav className="app-card grid divide-y divide-[var(--border)] px-4 sm:grid-cols-3 sm:divide-x sm:divide-y-0" aria-label="Privacy and legal links">
            <Link href="/privacy" className="py-3 text-sm font-semibold hover:text-emerald-700 sm:px-3">Privacy policy</Link>
            <Link href="/terms" className="py-3 text-sm font-semibold hover:text-emerald-700 sm:px-3">Terms of service</Link>
            <Link href="/data-deletion" className="py-3 text-sm font-semibold hover:text-emerald-700 sm:px-3">Data deletion</Link>
          </nav>
        </section>

      </div>
    </main>
  );
}
