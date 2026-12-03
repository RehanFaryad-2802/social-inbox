"use client";

import { useEffect, useState } from "react";
import {
  defaultFilterDefaults,
  isFilterDefaults,
  type FilterDefaults,
} from "@/lib/app-settings";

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
        if (!response.ok) throw new Error(result.error || "Could not load saved filters.");
        if (!active) return;
        if (result.storageAvailable === false || result.filterDefaultsAvailable === false) {
          setDefaults(localDefaults ?? defaultFilterDefaults);
          setError(result.warning || "Apply the saved-filter migration to sync defaults across devices; local defaults are still available.");
          return;
        }
        if (!isFilterDefaults(result.settings?.filterDefaults)) {
          throw new Error("The saved filter defaults returned by settings were invalid.");
        }
        const remoteDefaults = result.settings.filterDefaults;
        const effectiveDefaults = localDefaults?.saved[page] && !remoteDefaults.saved[page]
          ? localDefaults
          : remoteDefaults;
        setDefaults(effectiveDefaults);
        window.localStorage.setItem(localDefaultsKey(userId), JSON.stringify(effectiveDefaults));
        setError("");
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(cause instanceof Error ? cause.message : "Could not load saved filters.");
        }
      });

    return () => {
      active = false;
      window.clearTimeout(localRead);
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
      const response = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          filterDefaults: { [page]: filters, saved: { [page]: true } },
        }),
      });
      const result = await response.json() as SettingsResponse;
      if (!response.ok) throw new Error(result.error || "Could not save filter defaults to your account.");
      if (!isFilterDefaults(result.settings?.filterDefaults)) {
        throw new Error("The saved filter defaults returned by settings were invalid.");
      }
      setDefaults(result.settings.filterDefaults);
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
      setError(localCacheError
        ? `Saved on this device only. Account sync failed: ${message} Local cache error: ${localCacheError}`
        : `Saved on this device only. Account sync failed: ${message}`);
    } finally {
      setSaving(false);
    }
  }

  return {
    defaultFilters: defaults[page],
    hasSavedDefault: defaults.saved[page],
    ready,
    saving,
    error,
    saveDefault,
  };
}
