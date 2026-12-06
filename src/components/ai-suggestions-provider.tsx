"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useSession } from "next-auth/react";
import {
  defaultAppSettings,
  isAppSettings,
  type AppSettings,
} from "@/lib/app-settings";
import {
  readLocalSettings,
  saveLocalSettings,
  storeLocalSettings,
  syncPendingSettings,
} from "@/lib/client-settings";

type AiPreferencesResult = {
  settings: AppSettings;
  storageAvailable: boolean;
};

type AiSuggestionsContextValue = {
  enabled: boolean;
  consentAccepted: boolean;
  loading: boolean;
  saving: boolean;
  storageAvailable: boolean;
  providerName: string;
  savePreferences: (
    enabled: boolean,
    consentAccepted: boolean,
  ) => Promise<AiPreferencesResult>;
};

const AiSuggestionsContext = createContext<AiSuggestionsContextValue | null>(null);
const defaultProviderName = "Google's Gemini API";

export function AiSuggestionsProvider({ children }: { children: ReactNode }) {
  const { data: session, status } = useSession();
  const userId = session?.user?.id;
  const [settings, setSettings] = useState<AppSettings>(defaultAppSettings);
  const [loadedUserId, setLoadedUserId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [storageAvailable, setStorageAvailable] = useState(true);
  const [providerName, setProviderName] = useState(defaultProviderName);
  const loading = status === "loading" ||
    (status === "authenticated" && loadedUserId !== userId);

  useEffect(() => {
    let active = true;
    if (status === "loading" || status !== "authenticated" || !userId) {
      return () => {
        active = false;
      };
    }

    const providerRequest = fetch("/api/ai/suggest-replies", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) return;
        const providerResult = await response.json() as { providerName?: string };
        if (active && typeof providerResult.providerName === "string") {
          setProviderName(providerResult.providerName);
        }
      })
      .catch(() => undefined);
    const load = async () => {
      try {
        const syncedSettings = await syncPendingSettings(userId);
        if (!active) return;
        if (syncedSettings) {
          setSettings(syncedSettings);
          setStorageAvailable(true);
          await providerRequest;
          if (!active) return;
          setLoadedUserId(userId);
        } else {
          const settingsResponse = await fetch("/api/settings", { cache: "no-store" });
          const result = await settingsResponse.json() as {
            settings?: unknown;
            storageAvailable?: boolean;
          };
          if (!active) return;

          if (
            settingsResponse.status === 503 ||
            (settingsResponse.ok && result.storageAvailable === false)
          ) {
            setSettings(
              userId
                ? readLocalSettings(userId) ??
                  (isAppSettings(result.settings) ? result.settings : defaultAppSettings)
                : defaultAppSettings,
            );
            setStorageAvailable(false);
            window.localStorage.setItem("social-inbox-settings-storage-available", "false");
          } else if (!settingsResponse.ok || !isAppSettings(result.settings)) {
            throw new Error("Could not load AI preferences.");
          } else {
            setSettings(result.settings);
            setStorageAvailable(true);
            window.localStorage.setItem("social-inbox-settings-storage-available", "true");
          }

          await providerRequest;
          if (active) setLoadedUserId(userId);
        }
      } catch {
        if (!active) return;
        setSettings(userId ? readLocalSettings(userId) ?? defaultAppSettings : defaultAppSettings);
        setStorageAvailable(false);
        window.localStorage.setItem("social-inbox-settings-storage-available", "false");
        setLoadedUserId(userId);
      }
    };

    void load();
    return () => {
      active = false;
    };
  }, [status, userId]);

  const savePreferences = useCallback(async (
    enabled: boolean,
    consentAccepted: boolean,
  ): Promise<AiPreferencesResult> => {
    if (status !== "authenticated" || !userId) {
      throw new Error("Sign in to save AI preferences.");
    }

    const patch = {
      aiSuggestionsEnabled: enabled,
      aiConsentAccepted: consentAccepted,
    };
    const saveLocally = () => {
      const localSettings = saveLocalSettings(userId, patch, settings);
      setSettings(localSettings);
      setStorageAvailable(false);
      window.localStorage.setItem("social-inbox-settings-storage-available", "false");
      return { settings: localSettings, storageAvailable: false };
    };

    setSaving(true);
    try {
      if (
        !storageAvailable ||
        window.localStorage.getItem("social-inbox-settings-storage-available") === "false"
      ) {
        return saveLocally();
      }

      const response = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const result = await response.json() as { settings?: unknown; error?: string };
      if (response.status === 503) return saveLocally();
      if (!response.ok) throw new Error(result.error || "Could not save AI preferences.");
      if (!isAppSettings(result.settings)) {
        throw new Error("The AI preferences returned by the server were invalid.");
      }

      storeLocalSettings(userId, result.settings);
      setSettings(result.settings);
      setStorageAvailable(true);
      window.localStorage.setItem("social-inbox-settings-storage-available", "true");
      return { settings: result.settings, storageAvailable: true };
    } catch (error) {
      if (error instanceof TypeError) return saveLocally();
      throw error;
    } finally {
      setSaving(false);
    }
  }, [settings, status, storageAvailable, userId]);

  const isCurrentUserLoaded = status === "authenticated" && loadedUserId === userId;
  const value = useMemo<AiSuggestionsContextValue>(() => ({
    enabled: isCurrentUserLoaded && settings.aiSuggestionsEnabled,
    consentAccepted: isCurrentUserLoaded && settings.aiConsentAccepted,
    loading,
    saving,
    storageAvailable: !isCurrentUserLoaded || storageAvailable,
    providerName,
    savePreferences,
  }), [
    isCurrentUserLoaded,
    loading,
    providerName,
    savePreferences,
    saving,
    settings.aiConsentAccepted,
    settings.aiSuggestionsEnabled,
    storageAvailable,
  ]);

  return (
    <AiSuggestionsContext.Provider value={value}>
      {children}
    </AiSuggestionsContext.Provider>
  );
}

export function useAiSuggestionsSettings() {
  const context = useContext(AiSuggestionsContext);
  if (!context) {
    throw new Error("useAiSuggestionsSettings must be used within AiSuggestionsProvider.");
  }
  return context;
}
