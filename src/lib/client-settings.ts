import {
  defaultAppSettings,
  isAppSettings,
  mergeAppSettings,
  normalizeAiReplyStyle,
  type AppSettings,
} from "@/lib/app-settings";

const settingsKey = (userId: string) => `social-inbox-settings:${userId}`;
const pendingKey = (userId: string) => `social-inbox-settings-pending:${userId}`;
const syncs = new Map<string, Promise<AppSettings | null>>();

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function combinePatches(current: unknown, patch: unknown) {
  if (!isRecord(current) || !isRecord(patch)) return patch;
  const combined = { ...current, ...patch };
  if (isRecord(current.filterDefaults) && isRecord(patch.filterDefaults)) {
    combined.filterDefaults = {
      ...current.filterDefaults,
      ...patch.filterDefaults,
      posts: patch.filterDefaults.posts ?? current.filterDefaults.posts,
      inbox: patch.filterDefaults.inbox ?? current.filterDefaults.inbox,
      saved: {
        ...(isRecord(current.filterDefaults.saved) ? current.filterDefaults.saved : {}),
        ...(isRecord(patch.filterDefaults.saved) ? patch.filterDefaults.saved : {}),
      },
    };
  }
  return combined;
}

export function readLocalSettings(userId: string) {
  const saved = window.localStorage.getItem(settingsKey(userId));
  if (!saved) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(saved);
  } catch (error) {
    console.error("Could not parse settings saved on this device:", error);
    return null;
  }
  if (!isRecord(parsed)) return null;
  const normalized = {
    ...defaultAppSettings,
    ...parsed,
    aiStyle: normalizeAiReplyStyle(parsed.aiStyle),
    aiSuggestionsEnabled: parsed.aiSuggestionsEnabled === true,
    aiConsentAccepted: parsed.aiConsentAccepted === true,
  };
  return isAppSettings(normalized) ? normalized : null;
}

export function saveLocalSettings(
  userId: string,
  patch: unknown,
  fallback: AppSettings = defaultAppSettings,
) {
  const current = readLocalSettings(userId) ?? fallback;
  const settings = mergeAppSettings(current, patch);
  if (!settings) throw new Error("Choose valid settings values.");
  const savedPatch = window.localStorage.getItem(pendingKey(userId));
  let pendingPatch: unknown = {};
  if (savedPatch) {
    try {
      pendingPatch = JSON.parse(savedPatch);
    } catch (error) {
      console.error("Could not parse settings pending sync on this device:", error);
    }
  }
  window.localStorage.setItem(settingsKey(userId), JSON.stringify(settings));
  window.localStorage.setItem(pendingKey(userId), JSON.stringify(combinePatches(pendingPatch, patch)));
  return settings;
}

export function storeLocalSettings(userId: string, settings: AppSettings) {
  window.localStorage.setItem(settingsKey(userId), JSON.stringify(settings));
  window.localStorage.removeItem(pendingKey(userId));
}

export function hasPendingSettings(userId: string) {
  return Boolean(window.localStorage.getItem(pendingKey(userId)));
}

export async function syncPendingSettings(userId: string) {
  const existingSync = syncs.get(userId);
  if (existingSync) return existingSync;

  const sync = (async () => {
    const savedPatch = window.localStorage.getItem(pendingKey(userId));
    if (!savedPatch) return null;
    let patch: unknown;
    try {
      patch = JSON.parse(savedPatch);
    } catch (error) {
      console.error("Could not parse settings pending sync on this device:", error);
      throw new Error("Saved settings could not be synced because the local data is invalid.");
    }
    if (!mergeAppSettings(defaultAppSettings, patch)) {
      throw new Error("Saved settings could not be synced because the local data is invalid.");
    }
    const settings = readLocalSettings(userId);
    if (!settings) throw new Error("Saved device settings are invalid.");

    const response = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (response.status === 503) return null;
    const result = await response.json() as { settings?: unknown; error?: string };
    if (!response.ok) throw new Error(result.error || "Could not sync device settings.");
    if (!isAppSettings(result.settings)) {
      throw new Error("The settings returned by the server were invalid.");
    }

    storeLocalSettings(userId, result.settings);
    window.dispatchEvent(new CustomEvent("social-inbox-settings-synced", {
      detail: { userId, settings: result.settings },
    }));
    return result.settings;
  })();

  syncs.set(userId, sync);
  try {
    return await sync;
  } finally {
    syncs.delete(userId);
  }
}
