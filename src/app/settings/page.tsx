"use client";

import Link from "next/link";
import { useSession } from "next-auth/react";
import { useEffect, useState } from "react";
import { ArrowLeft, LoaderCircle, Trash2 } from "lucide-react";
import type { AppSettings } from "@/lib/app-settings";
import { clearClientCache } from "@/lib/client-cache";
import ThemeToggle from "@/components/theme-toggle";
import { useTheme } from "@/components/theme-provider";

type SettingsResponse = {
  settings: AppSettings;
  cacheStats: { items: number; bytes: number };
  error?: string;
};

const selectClass =
  "mt-1 block w-full min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--foreground)]";

export default function SettingsPage() {
  const { data: session, status } = useSession();
  const { setTheme } = useTheme();
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [cacheStats, setCacheStats] = useState<SettingsResponse["cacheStats"] | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [clearing, setClearing] = useState(false);
  const userId = session?.user?.id;

  async function loadSettings() {
    const response = await fetch("/api/settings", { cache: "no-store" });
    const result = await response.json() as SettingsResponse;
    if (!response.ok) throw new Error(result.error || "Could not load settings.");
    setSettings(result.settings);
    setCacheStats(result.cacheStats);
  }

  useEffect(() => {
    if (status !== "authenticated") return;
    let active = true;
    void fetch("/api/settings", { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json() as SettingsResponse;
        if (!response.ok) throw new Error(result.error || "Could not load settings.");
        if (!active) return;
        setSettings(result.settings);
        setCacheStats(result.cacheStats);
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load settings.");
      });
    return () => {
      active = false;
    };
  }, [status]);

  async function save(nextSettings: AppSettings) {
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(nextSettings),
      });
      const result = await response.json() as SettingsResponse;
      if (!response.ok) throw new Error(result.error || "Could not save settings.");
      setSettings(result.settings);
      if (result.settings.theme) setTheme(result.settings.theme);
      window.localStorage.setItem("social-inbox-cache-enabled", String(result.settings.cacheEnabled));
      window.localStorage.setItem("social-inbox-avatar-style", result.settings.avatarStyle);
      window.dispatchEvent(new Event("social-inbox-avatar-style-change"));
      if (settings?.cacheEnabled && !result.settings.cacheEnabled && userId) {
        await clearClientCache(userId);
      }
      await loadSettings();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save settings.");
    } finally {
      setSaving(false);
    }
  }

  async function clearCache() {
    if (!userId) return;
    setClearing(true);
    setError("");
    try {
      const response = await fetch("/api/cache", { method: "DELETE" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not clear server cache.");
      await clearClientCache(userId);
      await loadSettings();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not clear cached data.");
    } finally {
      setClearing(false);
    }
  }

  if (status === "loading" || (status === "authenticated" && !settings)) {
    return <main className="grid min-h-screen place-items-center text-sm text-[var(--muted)]"><LoaderCircle className="mr-2 h-4 w-4 animate-spin" />Loading settings...</main>;
  }

  if (!session) {
    return <main className="grid min-h-screen place-items-center px-4 text-[var(--foreground)]">Sign in to manage settings.</main>;
  }

  if (!settings) {
    return <main className="mx-auto max-w-3xl p-4 text-[var(--foreground)]"><p role="alert">{error}</p></main>;
  }

  const update = (patch: Partial<AppSettings>) => void save({ ...settings, ...patch });

  return (
    <main className="min-h-screen bg-[var(--background)] px-4 py-6 text-[var(--foreground)]">
      <div className="mx-auto max-w-3xl">
        <header className="mb-6 flex min-w-0 flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold">Settings</h1>
            <p className="break-all text-sm text-[var(--muted)]">{session.user?.email}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ThemeToggle />
            <Link href="/" className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] px-3 py-2 text-sm font-semibold">
              <ArrowLeft className="h-4 w-4" /> Posts
            </Link>
          </div>
        </header>

        {error && <p role="alert" className="mb-4 break-words rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</p>}

        <div className="space-y-5">
          <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-6">
            <h2 className="text-lg font-semibold">Cache</h2>
            <label className="mt-4 flex items-center justify-between gap-3 text-sm">
              <span>Keep a private server and device cache</span>
              <input type="checkbox" checked={settings.cacheEnabled} onChange={(event) => update({ cacheEnabled: event.target.checked })} disabled={saving} />
            </label>
            <label className="mt-4 block text-sm">
              Delete cached data older than
              <select className={selectClass} value={settings.cacheRetentionDays} onChange={(event) => update({ cacheRetentionDays: Number(event.target.value) as AppSettings["cacheRetentionDays"] })} disabled={saving}>
                <option value={1}>1 day</option><option value={7}>7 days</option><option value={30}>30 days</option><option value={0}>Never</option>
              </select>
            </label>
            <p className="mt-3 text-sm text-[var(--muted)]">
              Server cache: {cacheStats?.items ?? 0} items, {formatBytes(cacheStats?.bytes ?? 0)}.
            </p>
            <button type="button" onClick={() => void clearCache()} disabled={clearing} className="mt-4 inline-flex max-w-full items-center gap-2 rounded-lg border border-[var(--border)] px-3 py-2 text-sm font-semibold disabled:opacity-50">
              <Trash2 className="h-4 w-4" />{clearing ? "Clearing..." : "Clear cache now"}
            </button>
          </section>

          <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-6">
            <h2 className="text-lg font-semibold">Refresh</h2>
            <label className="mt-3 block text-sm">
              Auto refresh
              <select className={selectClass} value={settings.refreshIntervalMinutes} onChange={(event) => update({ refreshIntervalMinutes: Number(event.target.value) as AppSettings["refreshIntervalMinutes"] })} disabled={saving}>
                <option value={0}>Off</option><option value={1}>Every minute</option><option value={5}>Every 5 minutes</option><option value={15}>Every 15 minutes</option>
              </select>
            </label>
          </section>

          <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-6">
            <h2 className="text-lg font-semibold">Display</h2>
            <label className="mt-3 block text-sm">
              Items per page
              <select className={selectClass} value={settings.itemsPerPage} onChange={(event) => update({ itemsPerPage: Number(event.target.value) as AppSettings["itemsPerPage"] })} disabled={saving}>
                <option value={20}>20</option><option value={50}>50</option><option value={100}>100</option>
              </select>
            </label>
            <label className="mt-3 block text-sm">
              Theme
              <select className={selectClass} value={settings.theme} onChange={(event) => update({ theme: event.target.value as AppSettings["theme"] })} disabled={saving}>
                <option value="light">Light</option><option value="dark">Dark</option><option value="system">System</option>
              </select>
            </label>
            <label className="mt-3 block text-sm">
              Default avatar style
              <select className={selectClass} value={settings.avatarStyle} onChange={(event) => update({ avatarStyle: event.target.value as AppSettings["avatarStyle"] })} disabled={saving}>
                <option value="initials">Initials</option><option value="icon">Icon</option><option value="colorful">Colorful</option>
              </select>
            </label>
          </section>
        </div>
      </div>
    </main>
  );
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
