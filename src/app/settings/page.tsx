"use client";

import Link from "next/link";
import { useSession } from "next-auth/react";
import { useEffect, useState } from "react";
import { LoaderCircle, Moon, Plus, Trash2, Unplug } from "lucide-react";
import {
  defaultAppSettings,
  isAppSettings,
  type AiReplyStyleSettings,
  type AppSettings,
} from "@/lib/app-settings";
import {
  readLocalSettings,
  saveLocalSettings,
  storeLocalSettings,
  syncPendingSettings,
} from "@/lib/client-settings";
import { clearClientCache } from "@/lib/client-cache";
import { useTheme } from "@/components/theme-provider";
import PlatformIcon from "@/components/platform-icon";
import SectionPageHeader from "@/components/section-page-header";
import NoticeInfo from "@/components/notice-info";
import ErrorDetails from "@/components/error-details";
import AiConsentDialog from "@/components/ai-consent-dialog";
import { useAiSuggestionsSettings } from "@/components/ai-suggestions-provider";
import type { ConnectionStatus, PlatformName } from "@/lib/platforms/types";

type ConnectionSummary = {
  platform: PlatformName;
  connected: boolean;
  status: ConnectionStatus;
  publishingReady?: boolean;
  publishingMessage?: string;
  accountName?: string;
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
const connectionPlatforms: PlatformName[] = ["youtube", "facebook", "instagram", "tiktok", "gmail"];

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
  const [connectionBusy, setConnectionBusy] = useState<PlatformName | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [aiConsentOpen, setAiConsentOpen] = useState(false);
  const [aiConsentError, setAiConsentError] = useState("");
  const [aiPreferenceMessage, setAiPreferenceMessage] = useState("");
  const [aiPreferenceDetails, setAiPreferenceDetails] = useState("");
  const [aiStyleDraftState, setAiStyleDraftState] = useState<{
    savedKey: string;
    value: AiReplyStyleSettings;
  }>({ savedKey: "", value: defaultAppSettings.aiStyle });
  const [aiStyleSaving, setAiStyleSaving] = useState(false);
  const [aiStyleError, setAiStyleError] = useState("");
  const [aiStyleSaved, setAiStyleSaved] = useState("");
  const [aiStylePreviewing, setAiStylePreviewing] = useState(false);
  const [aiStylePreview, setAiStylePreview] = useState("");
  const [aiStylePreviewError, setAiStylePreviewError] = useState("");
  const userId = session?.user?.id;

  const savedAiStyleKey = settings ? JSON.stringify(settings.aiStyle) : "";
  const aiStyleDraft = aiStyleDraftState.savedKey === savedAiStyleKey
    ? aiStyleDraftState.value
    : settings?.aiStyle ?? defaultAppSettings.aiStyle;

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
      setLastUpdated(Date.now());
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
    setLastUpdated(Date.now());
  }

  async function refreshConnections() {
    const response = await fetch("/api/connections", { cache: "no-store" });
    const result = await response.json() as {
      connections: ConnectionSummary[];
      error?: string;
    };
    if (!response.ok) throw new Error(result.error || "Could not load connections.");
    setConnections(result.connections);
    setConnectionsError("");
    setConnectionsLoaded(true);
  }

  async function refreshPage() {
    setRefreshing(true);
    setError("");
    setConnectionsError("");
    try {
      await loadSettings();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not refresh settings.");
      setRefreshing(false);
      return;
    }
    try {
      await refreshConnections();
    } catch (cause) {
      setConnectionsError(cause instanceof Error ? cause.message : "Could not refresh connections.");
    } finally {
      setRefreshing(false);
    }
  }

  async function disconnect(platform: PlatformName) {
    setConnectionBusy(platform);
    setConnectionsError("");
    try {
      const response = await fetch("/api/connections", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ platform }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || `Could not disconnect ${platform}.`);
      setConnections((current) => current.map((connection) => (
        connection.platform === platform
          ? { ...connection, connected: false, status: "not_connected", accountName: "" }
          : connection
      )));
      if (userId) await clearClientCache(userId);
      await refreshConnections();
    } catch (cause) {
      setConnectionsError(cause instanceof Error ? cause.message : `Could not disconnect ${platform}.`);
    } finally {
      setConnectionBusy(null);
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

  useEffect(() => {
    if (status !== "authenticated") return;
    let active = true;
    const load = async () => {
      try {
        const syncedSettings = userId ? await syncPendingSettings(userId) : null;
        if (!active) return;
        if (syncedSettings) {
          setSettings(syncedSettings);
          setLastUpdated(Date.now());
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
          setLastUpdated(Date.now());
          setCacheStats({ items: 0, bytes: 0 });
          setStorageAvailable(false);
          setLocalOnly(true);
          window.localStorage.setItem("social-inbox-settings-storage-available", "false");
          setError("");
          return;
        }
        if (!response.ok) throw new Error(result.error || "Could not load settings.");
        setSettings(result.settings);
        setLastUpdated(Date.now());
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
          setLastUpdated(Date.now());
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
    if (changedSettings.publishDryRun !== undefined && (localOnly || !storageAvailable)) {
      setError("Dry run needs server-side settings storage. Apply supabase/publish_jobs.sql and try again.");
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
          publishDryRun: nextSettings.publishDryRun,
        }),
      });
      const result = await response.json() as SettingsResponse;
      if (response.status === 503) {
        if (changedSettings.publishDryRun !== undefined) {
          throw new Error(result.error || "Apply supabase/publish_jobs.sql before changing Dry run.");
        }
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
        if (changedSettings.publishDryRun !== undefined) {
          setError("Dry run could not be saved to the server. Check your connection and try again.");
          setSaving(false);
          return;
        }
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
        setAiPreferenceDetails("Apply supabase/migrations/2026120602_ai_reply_suggestions.sql and supabase/ai_style.sql to enable AI suggestions.");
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

  function updateAiStyle(
    patch: Partial<Omit<AiReplyStyleSettings, "platformOverrides">> & {
      platformOverrides?: Partial<AiReplyStyleSettings["platformOverrides"]>;
    },
  ) {
    setAiStyleDraftState({
      savedKey: savedAiStyleKey,
      value: {
        ...aiStyleDraft,
        ...patch,
        platformOverrides: {
          ...aiStyleDraft.platformOverrides,
          ...patch.platformOverrides,
        },
      },
    });
    setAiStyleSaved("");
    setAiStyleError("");
  }

  async function saveAiStyle() {
    setAiStyleSaving(true);
    setAiStyleError("");
    setAiStyleSaved("");
    if (!userId) {
      setAiStyleError("Sign in to save AI reply style.");
      setAiStyleSaving(false);
      return;
    }
    if (localOnly || !storageAvailable) {
      setAiStyleError("AI reply style needs account settings storage. Apply supabase/ai_style.sql, then try again.");
      setAiStyleSaving(false);
      return;
    }
    try {
      const response = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ aiStyle: aiStyleDraft }),
      });
      const result = await response.json() as SettingsResponse;
      if (!response.ok) {
        throw new Error(result.error || `Could not save AI reply style (HTTP ${response.status}).`);
      }
      if (!isAppSettings(result.settings)) {
        throw new Error("The server returned invalid AI reply style settings.");
      }
      setSettings(result.settings);
      setAiStyleDraftState({
        savedKey: JSON.stringify(result.settings.aiStyle),
        value: result.settings.aiStyle,
      });
      setStorageAvailable(true);
      setLocalOnly(false);
      window.localStorage.setItem("social-inbox-settings-storage-available", "true");
      storeLocalSettings(userId, result.settings);
      setAiStyleSaved("AI reply style saved.");
    } catch (cause) {
      setAiStyleError(cause instanceof Error ? cause.message : "Could not save AI reply style.");
    } finally {
      setAiStyleSaving(false);
    }
  }

  async function previewAiStyle() {
    setAiStylePreviewing(true);
    setAiStylePreview("");
    setAiStylePreviewError("");
    try {
      const response = await fetch("/api/ai/suggest-replies", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preview: true, aiStyle: aiStyleDraft }),
      });
      const result = await response.json() as {
        reply?: string;
        message?: string;
        error?: { message?: string; details?: string };
      };
      if (!response.ok) {
        throw new Error(result.error?.message || `Preview failed (HTTP ${response.status}).`);
      }
      if (!result.reply) {
        setAiStylePreviewError(result.message || "No preview reply was returned.");
        return;
      }
      setAiStylePreview(result.reply);
    } catch (cause) {
      setAiStylePreviewError(cause instanceof Error ? cause.message : "Could not generate the style preview.");
    } finally {
      setAiStylePreviewing(false);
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
          <SectionPageHeader
            title="Settings"
            lastUpdated={lastUpdated}
            onRefresh={() => void refreshPage()}
            refreshing={refreshing}
          />
          <div className="grid min-h-[60vh] place-items-center text-sm text-[var(--muted)]"><Moon className="mr-2 h-4 w-4 animate-spin" />Loading settings...</div>
        </main>
      );
    }
  }

  if (!session) {
    return (
      <main className="settings-page min-h-[100dvh] bg-[var(--background)] pb-[calc(56px+env(safe-area-inset-bottom))] text-[var(--foreground)]">
        <SectionPageHeader
          title="Settings"
          lastUpdated={lastUpdated}
          onRefresh={() => void refreshPage()}
          refreshing={refreshing}
        />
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

          <section className="app-card p-4 sm:p-6">
            <h2 className="mb-3 border-b border-[var(--border)] pb-3 text-lg font-semibold">Publishing</h2>
            <label className="flex items-center justify-between gap-3 text-sm">
              <span>
                <span className="block font-medium">Dry run</span>
                <span className="mt-1 block text-xs text-[var(--muted)]">
                  Use mock publishers. No posts are sent to social platforms.
                </span>
              </span>
              <input
                type="checkbox"
                checked={settings.publishDryRun}
                onChange={(event) => update({ publishDryRun: event.target.checked })}
                disabled={saving}
                aria-label="Dry run"
              />
            </label>
            {!settings.publishDryRun && (
              <p className="mt-3 text-xs text-amber-700 dark:text-amber-300">
                Dry run is off. Publishing sends posts to the selected connected account after confirmation.
              </p>
            )}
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

          <section className="app-card space-y-4 p-4 sm:p-6">
            <div>
              <h2 className="text-lg font-semibold">AI reply style</h2>
              <p className="mt-1 text-sm text-[var(--muted)]">
                These preferences guide drafts. Safety rules and platform limits still apply.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm">
                Default style
                <select
                  className={selectClass}
                  value={aiStyleDraft.style}
                  onChange={(event) => updateAiStyle({
                    style: event.target.value as AiReplyStyleSettings["style"],
                  })}
                  disabled={aiStyleSaving}
                >
                  <option value="friendly">Friendly</option>
                  <option value="professional">Professional</option>
                  <option value="short">Short and casual</option>
                </select>
              </label>
              <label className="text-sm">
                Emoji
                <select
                  className={selectClass}
                  value={aiStyleDraft.emoji}
                  onChange={(event) => updateAiStyle({
                    emoji: event.target.value as AiReplyStyleSettings["emoji"],
                  })}
                  disabled={aiStyleSaving}
                >
                  <option value="none">None</option>
                  <option value="some">Some</option>
                </select>
              </label>
              <label className="text-sm">
                Length
                <select
                  className={selectClass}
                  value={aiStyleDraft.length}
                  onChange={(event) => updateAiStyle({
                    length: event.target.value as AiReplyStyleSettings["length"],
                  })}
                  disabled={aiStyleSaving}
                >
                  <option value="short">Short</option>
                  <option value="medium">Medium</option>
                </select>
              </label>
              <label className="text-sm">
                Language
                <select
                  className={selectClass}
                  value={aiStyleDraft.language}
                  onChange={(event) => updateAiStyle({
                    language: event.target.value as AiReplyStyleSettings["language"],
                  })}
                  disabled={aiStyleSaving}
                >
                  <option value="match">Match the message</option>
                  <option value="english">Always English</option>
                </select>
              </label>
            </div>
            <label className="block text-sm">
              Tell the AI how to reply
              <textarea
                value={aiStyleDraft.instructions}
                maxLength={500}
                rows={4}
                onChange={(event) => updateAiStyle({ instructions: event.target.value })}
                placeholder="I am a tech YouTuber. Reply short and friendly, thank people, use Roman Urdu if they write it, never promise anything."
                className={`${selectClass} resize-y`}
                disabled={aiStyleSaving}
              />
              <span className="mt-1 block text-right text-xs text-[var(--muted)]">
                {aiStyleDraft.instructions.length}/500
              </span>
            </label>
            <details className="rounded-lg border border-[var(--border)] p-3">
              <summary className="cursor-pointer text-sm font-semibold">Platform-specific instructions (optional)</summary>
              <div className="mt-3 space-y-3">
                {([
                  ["youtube", "YouTube"],
                  ["facebook", "Facebook"],
                  ["instagram", "Instagram"],
                  ["gmail", "Gmail"],
                ] as const).map(([platform, label]) => (
                  <label key={platform} className="block text-sm">
                    {label}
                    <textarea
                      value={aiStyleDraft.platformOverrides[platform]}
                      maxLength={300}
                      rows={2}
                      onChange={(event) => updateAiStyle({
                        platformOverrides: { [platform]: event.target.value },
                      })}
                      className={`${selectClass} resize-y`}
                      disabled={aiStyleSaving}
                    />
                    <span className="mt-1 block text-right text-xs text-[var(--muted)]">
                      {aiStyleDraft.platformOverrides[platform].length}/300
                    </span>
                  </label>
                ))}
              </div>
            </details>
            <p className="text-xs text-[var(--muted)]">
              Preview sends a made-up YouTube comment and these style preferences to {aiPreferences.providerName}; it does not send conversation text.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void saveAiStyle()}
                disabled={aiStyleSaving}
                className="rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {aiStyleSaving ? "Saving..." : "Save style"}
              </button>
              <button
                type="button"
                onClick={() => void previewAiStyle()}
                disabled={aiStylePreviewing || aiStyleSaving}
                className="rounded-lg border border-[var(--border)] px-3 py-2 text-sm font-semibold disabled:opacity-50"
              >
                {aiStylePreviewing ? "Generating preview..." : "Preview"}
              </button>
            </div>
            {aiStyleSaved && <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">{aiStyleSaved}</p>}
            {aiStyleError && <p role="alert" className="break-words text-sm text-rose-700 dark:text-rose-300">{aiStyleError}</p>}
            {aiStylePreviewError && <p role="alert" className="break-words text-sm text-rose-700 dark:text-rose-300">{aiStylePreviewError}</p>}
            {aiStylePreview && (
              <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-3">
                <p className="mt-1 whitespace-pre-wrap text-sm">{aiStylePreview}</p>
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
                  <p className="break-words">{connectionsError}</p>
                </div>
              )}
              <ul aria-label="Connection status" className="mt-3 divide-y divide-[var(--border)]">
                {connectionPlatforms.map((platform) => {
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
                  const needsReconnect = connection?.status === "token_expired" ||
                    connection?.status === "no_page" ||
                    connection?.publishingReady === false;
                  return (
                    <li key={platform} className="flex min-w-0 flex-wrap items-center justify-between gap-2 py-3">
                      <div className="flex min-w-0 items-center gap-2">
                        <PlatformIcon platform={platform} />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold capitalize text-[var(--foreground)]">{platform}</p>
                          <p className="text-xs text-[var(--muted)]">
                            {connection?.publishingMessage ||
                              (connection?.status === "no_page" ? "Needs a Facebook Page" : connection?.status === "token_expired" ? "Connection expired" : connection?.accountName || label)}
                          </p>
                          {(connection?.error || connection?.statusMessage) && (
                            <ErrorDetails message={connection.error || connection.statusMessage || ""} />
                          )}
                        </div>
                      </div>
                      <div className="flex shrink-0 gap-2">
                        {connectionsLoaded && connection && (needsReconnect || !connection.connected) && (
                          <button
                            type="button"
                            disabled={connectionBusy === platform}
                            onClick={() => connect(platform)}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                          >
                            {connectionBusy === platform ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                            {needsReconnect ? "Reconnect" : "Connect"}
                          </button>
                        )}
                        {connectionsLoaded && connection && (connection.connected || needsReconnect) && (
                          <button
                            type="button"
                            disabled={connectionBusy === platform}
                            onClick={() => {
                              if (window.confirm(`Disconnect ${platform}? You can reconnect it later.`)) {
                                void disconnect(platform);
                              }
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-xs font-semibold text-[var(--foreground)] disabled:opacity-50"
                          >
                            {connectionBusy === platform ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Unplug className="h-3.5 w-3.5" />}
                            Disconnect
                          </button>
                        )}
                      </div>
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
