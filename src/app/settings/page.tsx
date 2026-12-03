"use client";

import Link from "next/link";
import { useSession } from "next-auth/react";
import { useEffect, useState } from "react";
import { Moon, Trash2 } from "lucide-react";
import type { AppSettings } from "@/lib/app-settings";
import { clearClientCache } from "@/lib/client-cache";
import { useTheme } from "@/components/theme-provider";
import SectionPageHeader from "@/components/section-page-header";

type SettingsResponse = {
  settings: AppSettings;
  cacheStats: { items: number; bytes: number };
  storageAvailable?: boolean;
  warning?: string;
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
  const [storageAvailable, setStorageAvailable] = useState(true);
  const userId = session?.user?.id;

  async function loadSettings() {
    const response = await fetch("/api/settings", { cache: "no-store" });
    const result = await response.json() as SettingsResponse;
    if (!response.ok) throw new Error(result.error || "Could not load settings.");
    setSettings(result.settings);
    setCacheStats(result.cacheStats);
    setStorageAvailable(result.storageAvailable !== false);
    setError(result.warning ?? "");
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
        setStorageAvailable(result.storageAvailable !== false);
        setError(result.warning ?? "");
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
        body: JSON.stringify({
          cacheEnabled: nextSettings.cacheEnabled,
          cacheRetentionDays: nextSettings.cacheRetentionDays,
          refreshIntervalMinutes: nextSettings.refreshIntervalMinutes,
          itemsPerPage: nextSettings.itemsPerPage,
          theme: nextSettings.theme,
          avatarStyle: nextSettings.avatarStyle,
        }),
      });
      const result = await response.json() as SettingsResponse;
      if (!response.ok) throw new Error(result.error || "Could not save settings.");
      setSettings(result.settings);
      setStorageAvailable(result.storageAvailable !== false);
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
    if (status === "loading" || !error) {
      return (
        <main className="min-h-screen bg-[var(--background)] text-[var(--foreground)]">
          <SectionPageHeader title="Settings" />
          <div className="grid min-h-[60vh] place-items-center text-sm text-[var(--muted)]"><Moon className="mr-2 h-4 w-4 animate-spin" />Loading settings...</div>
        </main>
      );
    }
  }

  if (!session) {
    return (
      <main className="min-h-screen bg-[var(--background)] text-[var(--foreground)]">
        <SectionPageHeader title="Settings" />
        <div className="grid min-h-[60vh] place-items-center px-4">Sign in to manage settings.</div>
      </main>
    );
  }

  if (!settings) {
    return (
      <main className="min-h-screen bg-[var(--background)] px-4 py-8 text-[var(--foreground)]">
        <SectionPageHeader title="Settings" />
        <section className="mx-auto max-w-3xl rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <h1 className="text-xl font-bold">Settings unavailable</h1>
          <p role="alert" className="mt-2 break-words text-sm text-rose-700">
            {error || "Could not load settings."}
          </p>
          <Link href="/" className="mt-4 inline-flex rounded-lg border border-[var(--border)] px-3 py-2 text-sm font-semibold">
            Back to Posts
          </Link>
        </section>
      </main>
    );
  }

  const update = (patch: Partial<AppSettings>) => void save({ ...settings, ...patch });

  return (
    <main className="min-h-screen bg-[var(--background)] text-[var(--foreground)]">
      <SectionPageHeader title="Settings" />
      <div className="mx-auto max-w-2xl px-3 sm:px-5">
        {error && <p role="alert" className="mb-4 break-words rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</p>}

        <div className="space-y-5">
          {/* Cache Section */}
          <section className="app-card p-4 sm:p-6">
            <h2 className="mb-3 border-b border-[var(--border)] pb-3 text-lg font-semibold">Cache</h2>
            <div className="space-y-3">
              <label className="flex items-center justify-between gap-3 text-sm">
                <span>Keep a private server and device cache</span>
                <input
                  type="checkbox"
                  checked={settings.cacheEnabled}
                  onChange={(event) => update({ cacheEnabled: event.target.checked })}
                  disabled={saving || !storageAvailable}
                />
              </label>
              <label className="text-sm">
                Delete cached data older than
                <select
                  className={selectClass}
                  value={settings.cacheRetentionDays}
                  onChange={(event) =>
                    update({
                      cacheRetentionDays: Number(event.target.value) as AppSettings["cacheRetentionDays"],
                    })
                  }
                  disabled={saving || !storageAvailable}
                >
                  <option value={1}>1 day</option>
                  <option value={7}>7 days</option>
                  <option value={30}>30 days</option>
                  <option value={0}>Never</option>
                </select>
              </label>
              <p className="mt-2 text-sm text-[var(--muted)]">
                Server cache: {cacheStats?.items ?? 0} items, {formatBytes(cacheStats?.bytes ?? 0)}.
              </p>
              <button
                type="button"
                onClick={() => void clearCache()}
                disabled={clearing || !storageAvailable}
                className="mt-2 w-full inline-flex items-center gap-2 rounded-lg border border-[var(--border)] px-3 py-2 text-sm font-semibold disabled:opacity-50"
              >
                <Trash2 className="h-4 w-4" />{clearing ? "Clearing..." : "Clear cache now"}
              </button>
            </div>
          </section>

          {/* Refresh Section */}
          <section className="app-card p-4 sm:p-6">
            <h2 className="mb-3 border-b border-[var(--border)] pb-3 text-lg font-semibold">Refresh</h2>
            <div className="space-y-2">
              <label className="text-sm">
                Auto refresh
                <select
                  className={selectClass}
                  value={settings.refreshIntervalMinutes}
                  onChange={(event) => update({
                    refreshIntervalMinutes: Number(event.target.value) as AppSettings["refreshIntervalMinutes"],
                  })}
                  disabled={saving || !storageAvailable}
                >
                  <option value={0}>Off</option>
                  <option value={1}>Every minute</option>
                  <option value={5}>Every 5 minutes</option>
                  <option value={15}>Every 15 minutes</option>
                </select>
              </label>
            </div>
          </section>

          {/* Display Section */}
          <section className="app-card p-4 sm:p-6">
            <h2 className="mb-3 border-b border-[var(--border)] pb-3 text-lg font-semibold">Display</h2>
            <div className="space-y-3">
              <label className="text-sm">
                Items per page
                <select
                  className={selectClass}
                  value={settings.itemsPerPage}
                  onChange={(event) =>
                    update({
                      itemsPerPage: Number(event.target.value) as AppSettings["itemsPerPage"],
                    })
                  }
                  disabled={saving || !storageAvailable}
                >
                  <option value={20}>20</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                </select>
              </label>
              <label className="text-sm">
                Theme
                <select
                  className={selectClass}
                  value={settings.theme}
                  onChange={(event) => update({ theme: event.target.value as AppSettings["theme"] })}
                  disabled={saving || !storageAvailable}
                >
                  <option value="light">Light</option>
                  <option value="dark">Dark</option>
                  <option value="system">System</option>
                </select>
              </label>
              <label className="text-sm">
                Default avatar style
                <select
                  className={selectClass}
                  value={settings.avatarStyle}
                  onChange={(event) =>
                    update({
                      avatarStyle: event.target.value as AppSettings["avatarStyle"],
                    })
                  }
                  disabled={saving || !storageAvailable}
                >
                  <option value="initials">Initials</option>
                  <option value="icon">Icon</option>
                  <option value="colorful">Colorful</option>
                </select>
              </label>
            </div>
          </section>

          <section className="app-card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-6">
            <div className="min-w-0">
              <h2 className="text-lg font-semibold">Connected platforms</h2>
              <p className="text-sm text-[var(--muted)]">Connect or disconnect your social accounts from Profile.</p>
            </div>
            <Link href="/profile#profile-connections" className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-[var(--border)] px-3 py-2 text-sm font-semibold">
              Manage connections
            </Link>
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
