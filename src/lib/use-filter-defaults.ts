"use client";

import { useEffect, useState } from "react";
import {
  defaultFilterDefaults,
  isFilterDefaults,
  type FilterDefaults,
} from "@/lib/app-settings";
import {
  readLocalSettings,
  saveLocalSettings,
} from "@/lib/client-settings";
import { getNoticeById } from "@/lib/notices";

type FilterPage = "posts" | "inbox";

type SettingsResponse = {
  settings?: { filterDefaults?: unknown };
  storageAvailable?: boolean;
  filterDefaultsAvailable?: boolean;
  warning?: string;
  error?: string;
};

function localDefaultsKey(userId: string) {
  return `social-inbox-filter-defaults:${userId}`;
}

export function useFilterDefaults<Page extends FilterPage>(
  userId: string | undefined,
  page: Page,
) {
  const [defaults, setDefaults] = useState<FilterDefaults>(defaultFilterDefaults);
  const [readyUserId, setReadyUserId] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [localOnly, setLocalOnly] = useState(false);

  useEffect(() => {
    if (!userId) return;

    let active = true;
    let localDefaults: FilterDefaults | null = null;
    let localReadError = "";
    try {
      const cached = window.localStorage.getItem(localDefaultsKey(userId));
      if (cached) {
        const parsed: unknown = JSON.parse(cached);
        if (isFilterDefaults(parsed)) localDefaults = parsed;
      }
    } catch (cause) {
      localReadError = cause instanceof Error
        ? cause.message
        : "Could not read saved filters from this device.";
    }

    const localRead = window.setTimeout(() => {
      if (localDefaults) setDefaults(localDefaults);
      if (localReadError) setError(localReadError);
      setReadyUserId(userId);
    }, 0);

    void fetch("/api/settings", { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json() as SettingsResponse;
        if (response.status === 503 || (response.ok && (
          result.storageAvailable === false || result.filterDefaultsAvailable === false
        ))) {
          if (!active) return;
          const localSettings = readLocalSettings(userId);
          setDefaults(localSettings?.filterDefaults ?? localDefaults ?? defaultFilterDefaults);
          setLocalOnly(true);
          window.localStorage.setItem("social-inbox-settings-storage-available", "false");
          setError("");
          return;
        }
        if (!response.ok) throw new Error(result.error || "Could not load saved filters.");
        if (!active) return;
        if (!isFilterDefaults(result.settings?.filterDefaults)) {
          throw new Error("The saved filter defaults returned by settings were invalid.");
        }
        const remoteDefaults = result.settings.filterDefaults;
        const effectiveDefaults = localDefaults?.saved[page] && !remoteDefaults.saved[page]
          ? localDefaults
          : remoteDefaults;
        setDefaults(effectiveDefaults);
        setLocalOnly(false);
        window.localStorage.setItem(localDefaultsKey(userId), JSON.stringify(effectiveDefaults));
        window.localStorage.setItem("social-inbox-settings-storage-available", "true");
        setError("");
      })
      .catch((cause: unknown) => {
        if (active) {
          const localSettings = readLocalSettings(userId);
          if (localSettings || localDefaults) {
            setDefaults(localSettings?.filterDefaults ?? localDefaults ?? defaultFilterDefaults);
            setLocalOnly(true);
            setError("");
          } else {
            setError(cause instanceof Error ? cause.message : "Could not load saved filters.");
          }
        }
      });

    const onSettingsSynced = (event: Event) => {
      if (!(event instanceof CustomEvent) || !event.detail || typeof event.detail !== "object") return;
      const detail = event.detail as { userId?: string; settings?: { filterDefaults?: unknown } };
      if (detail.userId !== userId || !isFilterDefaults(detail.settings?.filterDefaults)) return;
      setDefaults(detail.settings.filterDefaults);
      setLocalOnly(false);
      window.localStorage.setItem("social-inbox-settings-storage-available", "true");
      window.localStorage.setItem(localDefaultsKey(userId), JSON.stringify(detail.settings.filterDefaults));
    };
    window.addEventListener("social-inbox-settings-synced", onSettingsSynced);

    return () => {
      active = false;
      window.clearTimeout(localRead);
      window.removeEventListener("social-inbox-settings-synced", onSettingsSynced);
    };
  }, [page, userId]);

  const ready = Boolean(userId) && readyUserId === userId;

  async function saveDefault(filters: FilterDefaults[Page]) {
    if (!userId) {
      setError("Sign in to save filter defaults.");
      return;
    }

    const updatedDefaults = {
      ...defaults,
      [page]: filters,
      saved: { ...defaults.saved, [page]: true },
    };
    setDefaults(updatedDefaults);
    setError("");
    let localCacheError = "";
    try {
      window.localStorage.setItem(localDefaultsKey(userId), JSON.stringify(updatedDefaults));
    } catch (cause) {
      localCacheError = cause instanceof Error
        ? cause.message
        : "Could not cache the saved filters on this device.";
    }

    setSaving(true);
    try {
      if (localOnly) {
        const localSettings = saveLocalSettings(userId, {
          filterDefaults: { [page]: filters, saved: { [page]: true } },
        });
        setDefaults(localSettings.filterDefaults);
        window.localStorage.setItem("social-inbox-settings-storage-available", "false");
        setError("");
        return;
      }
      const response = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          filterDefaults: { [page]: filters, saved: { [page]: true } },
        }),
      });
      const result = await response.json() as SettingsResponse;
      if (response.status === 503) {
        const localSettings = saveLocalSettings(userId, {
          filterDefaults: { [page]: filters, saved: { [page]: true } },
        });
        setDefaults(localSettings.filterDefaults);
        setLocalOnly(true);
        window.localStorage.setItem("social-inbox-settings-storage-available", "false");
        setError("");
        return;
      }
      if (!response.ok) throw new Error(result.error || "Could not save filter defaults to your account.");
      if (!isFilterDefaults(result.settings?.filterDefaults)) {
        throw new Error("The saved filter defaults returned by settings were invalid.");
      }
      setDefaults(result.settings.filterDefaults);
      setLocalOnly(false);
      window.localStorage.setItem("social-inbox-settings-storage-available", "true");
      try {
        window.localStorage.setItem(localDefaultsKey(userId), JSON.stringify(result.settings.filterDefaults));
      } catch (cause) {
        localCacheError = cause instanceof Error
          ? cause.message
          : "Could not cache the saved filters on this device.";
      }
      setError(localCacheError ? `Saved to your account, but the local cache could not be updated: ${localCacheError}` : "");
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Could not save filter defaults to your account.";
      if (cause instanceof TypeError) {
        try {
          const localSettings = saveLocalSettings(userId, {
            filterDefaults: { [page]: filters, saved: { [page]: true } },
          });
          setDefaults(localSettings.filterDefaults);
          setLocalOnly(true);
          window.localStorage.setItem("social-inbox-settings-storage-available", "false");
          setError("");
          return;
        } catch (localError) {
          setError(localError instanceof Error ? localError.message : message);
          return;
        }
      }
      setError(localCacheError
        ? `Saved on this device only. Account sync failed: ${message} Local cache error: ${localCacheError}`
        : message);
    } finally {
      setSaving(false);
    }
  }

  return {
    defaultFilters: defaults[page],
    hasSavedDefault: defaults.saved[page],
    ready,
    saving,
    error: localOnly ? getNoticeById("settings-device-only").message : error,
    saveDefault,
  };
}
