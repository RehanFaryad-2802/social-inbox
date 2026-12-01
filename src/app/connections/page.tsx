"use client";

import Link from "next/link";
import { signIn, signOut, useSession } from "next-auth/react";
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, LoaderCircle, LogOut, Unplug } from "lucide-react";
import type { PlatformName } from "@/lib/platforms/types";
import ThemeToggle from "@/components/theme-toggle";
import { clearClientCache } from "@/lib/client-cache";

type Connection = {
  platform: PlatformName;
  connected: boolean;
  accountName: string;
  error?: string;
};

function PlatformMark({ platform }: { platform: PlatformName }) {
  const styles: Record<PlatformName, string> = {
    youtube: "bg-red-600",
    facebook: "bg-blue-600 rounded-full",
    instagram: "bg-gradient-to-br from-purple-600 via-pink-500 to-orange-400 rounded-md",
  };
  const marks: Record<PlatformName, string> = {
    youtube: "YT",
    facebook: "f",
    instagram: "IG",
  };
  return (
    <span className={`inline-flex h-7 w-7 items-center justify-center text-[10px] font-bold text-white ${styles[platform]}`}>
      {marks[platform]}
    </span>
  );
}

export default function ConnectionsPage() {
  const { data: session, status } = useSession();
  const [connections, setConnections] = useState<Connection[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<PlatformName | null>(null);
  const [error, setError] = useState("");

  const loadConnections = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/connections", { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not load connections.");
      setConnections(result.connections);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load connections.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (status !== "authenticated") return;
    let active = true;

    async function fetchConnections() {
      try {
        const response = await fetch("/api/connections", { cache: "no-store" });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Could not load connections.");
        if (active) setConnections(result.connections);
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load connections.");
      } finally {
        if (active) setLoading(false);
      }
    }

    void fetchConnections();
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
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || `Could not disconnect ${platform}.`);
      if (session?.user?.id) await clearClientCache(session.user.id);
      await loadConnections();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : `Could not disconnect ${platform}.`);
    } finally {
      setBusy(null);
    }
  }

  if (status === "loading") {
    return <main className="grid min-h-screen place-items-center text-sm text-[var(--muted)]">Loading...</main>;
  }

  if (!session) {
    return (
      <main className="grid min-h-screen place-items-center bg-[var(--background)] px-4">
        <section className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6">
          <h1 className="text-2xl font-bold text-[var(--foreground)]">Sign in to social-inbox</h1>
          <p className="mt-2 text-sm text-[var(--muted)]">Sign in with your primary account to manage your social connections.</p>
          <div className="mt-5 space-y-3">
            <button onClick={() => signIn("google", { callbackUrl: "/connections" })} className="h-11 w-full rounded-lg bg-slate-950 text-sm font-semibold text-white">
              Continue with Google
            </button>
            <button onClick={() => signIn("facebook", { callbackUrl: "/connections" })} className="h-11 w-full rounded-lg bg-blue-600 text-sm font-semibold text-white">
              Continue with Facebook
            </button>
          </div>
        </section>
      </main>
    );
  }

  const connected = connections.filter((item) => item.connected);
  const notConnected = connections.filter((item) => !item.connected);
  const startConnect = (platform: PlatformName) => {
    const connectRoutes: Record<PlatformName, string> = {
      youtube: "/api/connect/google",
      facebook: "/api/connect/facebook",
      instagram: "/api/connect/facebook",
    };
    window.location.assign(connectRoutes[platform]);
  };

  return (
    <main className="min-h-screen bg-[var(--background)] text-[var(--foreground)]">
      <header className="border-b border-[var(--border)] bg-[var(--surface)]">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-4">
          <div className="min-w-0">
            <h1 className="text-xl font-bold">Manage connections</h1>
            <p className="break-all text-xs text-[var(--muted)]">{session.user?.email}</p>
          </div>
          <div className="flex max-w-full flex-wrap items-center gap-2">
            <ThemeToggle />
            <Link href="/" className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] px-3 py-2 text-sm font-semibold">
              <ArrowLeft className="h-4 w-4" /> Inbox
            </Link>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-5xl space-y-8 px-4 py-7">
        {error && <p role="alert" className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</p>}

        {loading ? (
          <div className="space-y-3" aria-label="Loading connections">
            {[1, 2, 3].map((item) => <div key={item} className="h-20 animate-pulse rounded-xl bg-[var(--surface-muted)]" />)}
          </div>
        ) : (
          <>
            <ConnectionGroup
              title="Connected"
              emptyText="No platforms connected yet."
              items={connected}
              busy={busy}
              onDisconnect={disconnect}
              onConnect={startConnect}
            />
            <ConnectionGroup
              title="Not connected"
              emptyText="All platforms are connected."
              items={notConnected}
              busy={busy}
              onDisconnect={disconnect}
              onConnect={startConnect}
            />
          </>
        )}

        <section className="border-t border-[var(--border)] pt-6">
          <h2 className="mb-3 text-lg font-semibold">Account</h2>
          <div className="flex flex-col justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:flex-row sm:items-center">
            <div>
              <p className="font-semibold">{session.user?.name || "Signed in"}</p>
              <p className="break-all text-sm text-[var(--muted)]">{session.user?.email}</p>
            </div>
            <button
              type="button"
              onClick={() => {
                if (window.confirm("Are you sure you want to sign out?")) {
                  void signOut({ callbackUrl: "/" });
                }
              }}
              className="inline-flex items-center gap-2 self-start rounded-lg border border-[var(--border)] px-3 py-2 text-sm font-semibold text-[var(--foreground)] sm:self-auto"
            >
              <LogOut className="h-4 w-4" />
              Sign out
            </button>
          </div>
        </section>
      </div>
    </main>
  );
}

function ConnectionGroup({
  title,
  emptyText,
  items,
  busy,
  onDisconnect,
  onConnect,
}: {
  title: string;
  emptyText: string;
  items: Connection[];
  busy: PlatformName | null;
  onDisconnect: (platform: PlatformName) => void;
  onConnect: (platform: PlatformName) => void;
}) {
  return (
    <section>
      <h2 className="mb-3 text-lg font-semibold">{title}</h2>
      {items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[var(--border)] px-4 py-8 text-center text-sm text-[var(--muted)]">{emptyText}</p>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {items.map((connection) => (
            <article key={connection.platform} className="flex items-center justify-between gap-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm">
              <div className="flex min-w-0 items-center gap-3">
                <PlatformMark platform={connection.platform} />
                <div className="min-w-0">
                  <h3 className="font-semibold capitalize">{connection.platform}</h3>
                  {connection.connected ? (
                    <p className="truncate text-sm text-[var(--muted)]">{connection.accountName}</p>
                  ) : (
                    <p className="text-sm text-[var(--muted)]">Not connected</p>
                  )}
                  {connection.error && <p className="mt-1 text-xs text-rose-700">{connection.error}</p>}
                </div>
              </div>
              {connection.connected ? (
                <button
                  type="button"
                  disabled={busy === connection.platform}
                  onClick={() => onDisconnect(connection.platform)}
                  className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-[var(--border)] px-3 py-2 text-sm font-semibold text-[var(--foreground)] disabled:opacity-50"
                >
                  {busy === connection.platform ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Unplug className="h-4 w-4" />}
                  Disconnect
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy === connection.platform}
                  onClick={() => onConnect(connection.platform)}
                  className="shrink-0 rounded-lg bg-slate-950 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {busy === connection.platform ? "Connecting..." : "Connect"}
                </button>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
