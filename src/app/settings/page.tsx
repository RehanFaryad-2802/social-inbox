"use client";

import Link from "next/link";
import { useSession } from "next-auth/react";
import { useEffect, useState } from "react";
import { Moon, Trash2 } from "lucide-react";
import { defaultAppSettings, isAppSettings, type AppSettings } from "@/lib/app-settings";
import {
  readLocalSettings,
  saveLocalSettings,
  storeLocalSettings,
  syncPendingSettings,
} from "@/lib/client-settings";
import { clearClientCache } from "@/lib/client-cache";
import { useTheme } from "@/components/theme-provider";
import SectionPageHeader from "@/components/section-page-header";
import NoticeInfo from "@/components/notice-info";
import ErrorDetails from "@/components/error-details";
import AiConsentDialog from "@/components/ai-consent-dialog";
import { useAiSuggestionsSettings } from "@/components/ai-suggestions-provider";
import type { ConnectionStatus, PlatformName } from "@/lib/platforms/types";

type ConnectionSummary = {
  platform: PlatformName;
  status: ConnectionStatus;
  statusMessage?: string;
  error?: string;
};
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
  const { theme, setTheme } = useTheme();
  const aiPreferences = useAiSuggestionsSettings();
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [cacheStats, setCacheStats] = useState<SettingsResponse["cacheStats"] | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [storageAvailable, setStorageAvailable] = useState(true);
  const [localOnly, setLocalOnly] = useState(false);
  const [connections, setConnections] = useState<ConnectionSummary[]>([]);
  const [connectionsError, setConnectionsError] = useState("");
  const [connectionsLoaded, setConnectionsLoaded] = useState(false);
  const [aiConsentOpen, setAiConsentOpen] = useState(false);
  const [aiConsentError, setAiConsentError] = useState("");
  const [aiPreferenceMessage, setAiPreferenceMessage] = useState("");
  const [aiPreferenceDetails, setAiPreferenceDetails] = useState("");
  const userId = session?.user?.id;

  async function loadSettings() {
    const response = await fetch("/api/settings", { cache: "no-store" });
    const result = await response.json() as SettingsResponse;
    if (response.status === 503 || (response.ok && result.storageAvailable === false)) {
      const localSettings = userId ? readLocalSettings(userId) : null;
      setSettings(localSettings ?? result.settings ?? defaultAppSettings);
      setCacheStats({ items: 0, bytes: 0 });
      setStorageAvailable(false);
      setLocalOnly(true);
      window.localStorage.setItem("social-inbox-settings-storage-available", "false");
      setError("");
      return;
    }
    if (!response.ok) throw new Error(result.error || "Could not load settings.");
    setSettings(result.settings);
    setCacheStats(result.cacheStats);
    setStorageAvailable(result.storageAvailable !== false);
    setLocalOnly(false);
    window.localStorage.setItem("social-inbox-settings-storage-available", "true");
    window.localStorage.setItem("social-inbox-cache-enabled", String(result.settings.cacheEnabled));
    window.localStorage.setItem("social-inbox-avatar-style", result.settings.avatarStyle);
    window.dispatchEvent(new Event("social-inbox-avatar-style-change"));
    setError("");
  }

  useEffect(() => {
    if (status !== "authenticated") return;
    let active = true;
    const load = async () => {
      try {
        const syncedSettings = userId ? await syncPendingSettings(userId) : null;
        if (!active) return;
        if (syncedSettings) {
          setSettings(syncedSettings);
          setStorageAvailable(true);
          setLocalOnly(false);
          window.localStorage.setItem("social-inbox-settings-storage-available", "true");
          window.localStorage.setItem("social-inbox-cache-enabled", String(syncedSettings.cacheEnabled));
          window.localStorage.setItem("social-inbox-avatar-style", syncedSettings.avatarStyle);
          window.dispatchEvent(new Event("social-inbox-avatar-style-change"));
          setError("");
          return;
        }
        const response = await fetch("/api/settings", { cache: "no-store" });
        const result = await response.json() as SettingsResponse;
        if (!active) return;
        if (response.status === 503 || (response.ok && result.storageAvailable === false)) {
          const localSettings = userId ? readLocalSettings(userId) : null;
          setSettings(localSettings ?? result.settings ?? defaultAppSettings);
          setCacheStats({ items: 0, bytes: 0 });
          setStorageAvailable(false);
          setLocalOnly(true);
          window.localStorage.setItem("social-inbox-settings-storage-available", "false");
          setError("");
          return;
        }
        if (!response.ok) throw new Error(result.error || "Could not load settings.");
        setSettings(result.settings);
        setCacheStats(result.cacheStats);
        setStorageAvailable(true);
        setLocalOnly(false);
        window.localStorage.setItem("social-inbox-settings-storage-available", "true");
        window.localStorage.setItem("social-inbox-cache-enabled", String(result.settings.cacheEnabled));
        window.localStorage.setItem("social-inbox-avatar-style", result.settings.avatarStyle);
        window.dispatchEvent(new Event("social-inbox-avatar-style-change"));
        setError("");
      } catch (cause) {
        if (!active) return;
        const localSettings = userId ? readLocalSettings(userId) : null;
        if (localSettings) {
          setSettings(localSettings);
          setCacheStats({ items: 0, bytes: 0 });
          setStorageAvailable(false);
          setLocalOnly(true);
          window.localStorage.setItem("social-inbox-settings-storage-available", "false");
          setError("");
        } else {
          setError(cause instanceof Error ? cause.message : "Could not load settings.");
        }
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [status, userId]);

  useEffect(() => {
    if (status !== "authenticated") return;
    let active = true;
    void fetch("/api/connections", { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json() as {
          connections: ConnectionSummary[];
          error?: string;
        };
        if (!response.ok) throw new Error(result.error || "Could not load connections.");
        if (active) {
          setConnections(result.connections);
          const params = new URLSearchParams(window.location.search);
          const callbackError = params.get("connectionError");
          setConnectionsError(callbackError || "");
          if (callbackError || params.has("connected")) {
            params.delete("connectionError");
            params.delete("connection");
            params.delete("connected");
            const query = params.toString();
            window.history.replaceState(
              null,
              "",
              `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`,
            );
          }
          setConnectionsLoaded(true);
        }
      })
      .catch((cause: unknown) => {
        if (active) {
          setConnectionsError(cause instanceof Error ? cause.message : "Could not load connections.");
          setConnectionsLoaded(true);
        }
      });
    return () => {
      active = false;
    };
  }, [status]);

  useEffect(() => {
    const onSettingsSynced = (event: Event) => {
      if (!(event instanceof CustomEvent) || !event.detail || typeof event.detail !== "object") return;
      const detail = event.detail as { userId?: string; settings?: unknown };
      if (detail.userId !== userId || !isAppSettings(detail.settings)) return;
      setSettings(detail.settings);
      setStorageAvailable(true);
      setLocalOnly(false);
      window.localStorage.setItem("social-inbox-settings-storage-available", "true");
      window.localStorage.setItem("social-inbox-cache-enabled", String(detail.settings.cacheEnabled));
      window.localStorage.setItem("social-inbox-avatar-style", detail.settings.avatarStyle);
      window.dispatchEvent(new Event("social-inbox-avatar-style-change"));
      setError("");
    };
    window.addEventListener("social-inbox-settings-synced", onSettingsSynced);
    return () => window.removeEventListener("social-inbox-settings-synced", onSettingsSynced);
  }, [userId]);

  async function save(nextSettings: AppSettings, changedSettings: Partial<AppSettings>) {
    setSaving(true);
    setError("");
    if (!userId) {
      setError("Sign in to save settings.");
      setSaving(false);
      return;
    }
    try {
      if (localOnly || !storageAvailable) {
        const localSettings = saveLocalSettings(userId, changedSettings, nextSettings);
        setSettings(localSettings);
        setLocalOnly(true);
        window.localStorage.setItem("social-inbox-settings-storage-available", "false");
        setTheme(localSettings.theme);
        window.localStorage.setItem("social-inbox-cache-enabled", String(localSettings.cacheEnabled));
        window.localStorage.setItem("social-inbox-avatar-style", localSettings.avatarStyle);
        window.dispatchEvent(new Event("social-inbox-avatar-style-change"));
        return;
      }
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
      if (response.status === 503) {
        const localSettings = saveLocalSettings(userId, changedSettings, nextSettings);
        setSettings(localSettings);
        setStorageAvailable(false);
        setLocalOnly(true);
        window.localStorage.setItem("social-inbox-settings-storage-available", "false");
        setTheme(localSettings.theme);
        window.localStorage.setItem("social-inbox-cache-enabled", String(localSettings.cacheEnabled));
        window.localStorage.setItem("social-inbox-avatar-style", localSettings.avatarStyle);
        window.dispatchEvent(new Event("social-inbox-avatar-style-change"));
        return;
      }
      if (!response.ok) throw new Error(result.error || "Could not save settings.");
      setSettings(result.settings);
      setStorageAvailable(result.storageAvailable !== false);
      setLocalOnly(false);
      window.localStorage.setItem("social-inbox-settings-storage-available", "true");
      storeLocalSettings(userId, result.settings);
      if (result.settings.theme) setTheme(result.settings.theme);
      window.localStorage.setItem("social-inbox-cache-enabled", String(result.settings.cacheEnabled));
      window.localStorage.setItem("social-inbox-avatar-style", result.settings.avatarStyle);
      window.dispatchEvent(new Event("social-inbox-avatar-style-change"));
      if (settings?.cacheEnabled && !result.settings.cacheEnabled && userId) {
        await clearClientCache(userId);
      }
    } catch (cause) {
      if (cause instanceof TypeError && userId) {
        try {
          const localSettings = saveLocalSettings(userId, changedSettings, nextSettings);
          setSettings(localSettings);
          setStorageAvailable(false);
          setLocalOnly(true);
          window.localStorage.setItem("social-inbox-settings-storage-available", "false");
          setTheme(localSettings.theme);
          window.localStorage.setItem("social-inbox-cache-enabled", String(localSettings.cacheEnabled));
          window.localStorage.setItem("social-inbox-avatar-style", localSettings.avatarStyle);
          window.dispatchEvent(new Event("social-inbox-avatar-style-change"));
        } catch (localError) {
          setError(localError instanceof Error ? localError.message : "Could not save settings on this device.");
        }
      } else {
        setError(cause instanceof Error ? cause.message : "Could not save settings.");
      }
    } finally {
      setSaving(false);
    }
  }

  async function saveAiPreferences(
    enabled: boolean,
    consentAccepted: boolean,
  ): Promise<"saved" | "local" | "error"> {
    setAiConsentError("");
    setAiPreferenceMessage("");
    setAiPreferenceDetails("");
    try {
      const result = await aiPreferences.savePreferences(enabled, consentAccepted);
      setSettings(result.settings);
      setStorageAvailable(result.storageAvailable);
      setLocalOnly(!result.storageAvailable);
      if (!result.storageAvailable) {
        setAiPreferenceMessage(
          "This preference is saved on this device only. AI suggestions need account settings storage.",
        );
        setAiPreferenceDetails("Apply the Supabase AI reply suggestions migration to enable AI suggestions.");
      }
      return result.storageAvailable ? "saved" : "local";
    } catch (cause) {
      const details = cause instanceof Error ? cause.message : "The settings update failed.";
      setAiPreferenceMessage("Could not save the AI reply suggestions setting. Please try again.");
      setAiPreferenceDetails(details);
      setAiConsentError("Could not save your consent. Please try again.");
      return "error";
    }
  }

  async function allowAiConsent() {
    const outcome = await saveAiPreferences(true, true);
    if (outcome !== "error") {
      setAiConsentOpen(false);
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
        <main className="settings-page min-h-[100dvh] bg-[var(--background)] pb-[calc(56px+env(safe-area-inset-bottom))] text-[var(--foreground)]">
          <SectionPageHeader title="Settings" />
          <div className="grid min-h-[60vh] place-items-center text-sm text-[var(--muted)]"><Moon className="mr-2 h-4 w-4 animate-spin" />Loading settings...</div>
        </main>
      );
    }
  }

  if (!session) {
    return (
      <main className="settings-page min-h-[100dvh] bg-[var(--background)] pb-[calc(56px+env(safe-area-inset-bottom))] text-[var(--foreground)]">
        <SectionPageHeader title="Settings" />
        <div className="grid min-h-[60vh] place-items-center px-4">Sign in to manage settings.</div>
      </main>
    );
  }

  if (!settings) {
    return (
      <main className="settings-page min-h-[100dvh] bg-[var(--background)] px-4 pt-8 pb-[calc(56px+env(safe-area-inset-bottom))] text-[var(--foreground)]">
        <SectionPageHeader title="Settings" />
        <section className="mx-auto max-w-3xl rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <h1 className="text-xl font-bold">Settings unavailable</h1>
          <div role="alert" className="status-banner status-banner-error mt-2 rounded-lg px-3 py-2 text-sm">
            <p>Could not load settings. Please try again.</p>
            {error && <ErrorDetails message={error} />}
          </div>
          <Link href="/" className="mt-4 inline-flex rounded-lg border border-[var(--border)] px-3 py-2 text-sm font-semibold">
            Back to Posts
          </Link>
        </section>
      </main>
    );
  }

  const update = (patch: Partial<AppSettings>) => void save({ ...settings, ...patch }, patch);

  return (
    <main className="settings-page min-h-[100dvh] bg-[var(--background)] pb-[calc(56px+env(safe-area-inset-bottom))] text-[var(--foreground)]">
      <SectionPageHeader title="Settings" />
      <div className="mx-auto max-w-2xl px-3 sm:px-5">
        {localOnly && (
          <div role="status" className="mb-3"><NoticeInfo noticeId="settings-device-only" /></div>
        )}
        {error && (
          <div role="alert" className="status-banner status-banner-error mb-4 rounded-lg px-3 py-2 text-sm">
            <p>Could not load settings. Please try again.</p>
            <ErrorDetails message={error} />
          </div>
        )}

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
                  disabled={saving}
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
                  disabled={saving}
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
                  disabled={saving}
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
                  disabled={saving}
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
                  value={theme}
                  onChange={(event) => {
                    const selectedTheme = event.target.value as AppSettings["theme"];
                    setTheme(selectedTheme);
                    update({ theme: selectedTheme });
                  }}
                  disabled={saving}
                >
                  <option value="system">System</option>
                  <option value="light">Light</option>
                  <option value="dark">Dark</option>
                </select>
                <span className="mt-1 block text-xs text-[var(--muted)]">
                  System follows your device setting.
                </span>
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
                  disabled={saving}
                >
                  <option value="initials">Initials</option>
                  <option value="icon">Icon</option>
                  <option value="colorful">Colorful</option>
                </select>
              </label>
            </div>
          </section>

          <section className="app-card p-4 sm:p-6">
            <h2 className="mb-3 border-b border-[var(--border)] pb-3 text-lg font-semibold">
              AI reply suggestions
            </h2>
            <label className="flex items-center justify-between gap-3 text-sm">
              <span>Enable AI reply suggestions</span>
              <input
                type="checkbox"
                checked={aiPreferences.enabled}
                onChange={(event) => {
                  if (event.target.checked && !aiPreferences.consentAccepted) {
                    setAiConsentError("");
                    setAiConsentOpen(true);
                    return;
                  }
                  void saveAiPreferences(event.target.checked, aiPreferences.consentAccepted);
                }}
                disabled={aiPreferences.loading || aiPreferences.saving}
              />
            </label>
            <p className="mt-2 text-xs text-[var(--muted)]">
              AI is optional. Conversation text is sent to the configured AI provider only after you allow it.
              Nothing is sent automatically. <Link href="/privacy" className="font-semibold underline underline-offset-2">Privacy details</Link>.
            </p>
            {aiPreferenceMessage && (
              <div role="status" className="mt-2 text-xs text-[var(--muted)]">
                <p>{aiPreferenceMessage}</p>
                {aiPreferenceDetails && (
                  <details className="mt-1">
                    <summary className="cursor-pointer font-semibold">Details</summary>
                    <p className="mt-1 break-words">{aiPreferenceDetails}</p>
                  </details>
                )}
              </div>
            )}
          </section>

          <section className="app-card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-6">
            <div className="min-w-0">
              <h2 className="text-lg font-semibold">Connected platforms</h2>
              <div className="text-sm text-[var(--muted)]">
                <NoticeInfo noticeId="connections-managed-in-profile" />
              </div>
              {connectionsError && (
                <div role="alert" className="status-banner status-banner-error mt-2 rounded-lg px-2 py-1 text-xs">
                  <p>Could not load connections. Please try again.</p>
                  <ErrorDetails message={connectionsError} />
                </div>
              )}
              <ul aria-label="Connection status" className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                {(["facebook", "instagram", "tiktok"] as const).map((platform) => {
                  const connection = connections.find((item) => item.platform === platform);
                  const label = !connectionsLoaded
                    ? "Checking..."
                    : connection?.status === "token_expired"
                      ? "Token expired"
                      : connection?.status === "no_page"
                        ? "Needs a Page"
                      : connection?.status === "connected"
                        ? "Connected"
                        : connection?.status === "unavailable"
                          ? "Error"
                          : "Not connected";
                  return (
                    <li key={platform} className="text-xs text-[var(--muted)]">
                      <span className="capitalize">{platform}</span>: {label}
                      {(connection?.error || connection?.statusMessage) && (
                        <ErrorDetails message={connection.error || connection.statusMessage || ""} />
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
            <Link href="/profile#profile-connections" className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-[var(--border)] px-3 py-2 text-sm font-semibold">
              Manage connections
            </Link>
          </section>
        </div>
      </div>
      <AiConsentDialog
        open={aiConsentOpen}
        providerName={aiPreferences.providerName}
        saving={aiPreferences.saving}
        error={aiConsentError}
        onAllow={() => void allowAiConsent()}
        onCancel={() => {
          setAiConsentOpen(false);
          setAiConsentError("");
        }}
      />
    </main>
  );
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
