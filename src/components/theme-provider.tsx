"use client";

import { createContext, useCallback, useContext, useEffect, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { useSession } from "next-auth/react";
import { isAppSettings, type AppSettings } from "@/lib/app-settings";
import {
  hasPendingSettings,
  readLocalSettings,
  saveLocalSettings,
  storeLocalSettings,
  syncPendingSettings,
} from "@/lib/client-settings";

export type ThemeChoice = "light" | "dark" | "system";

type ThemeContextValue = {
  theme: ThemeChoice;
  setTheme: (theme: ThemeChoice) => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

function getSavedTheme(): ThemeChoice | null {
  if (typeof window === "undefined") return null;
  try {
    const saved = window.localStorage.getItem("social-inbox-theme");
    return saved === "light" || saved === "dark" || saved === "system" ? saved : null;
  } catch {
    return null;
  }
}

function getStoredTheme(): ThemeChoice {
  return getSavedTheme() ?? "system";
}

function getServerTheme(): ThemeChoice {
  return "system";
}

function subscribeToTheme(callback: () => void) {
  window.addEventListener("social-inbox-theme-change", callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener("social-inbox-theme-change", callback);
    window.removeEventListener("storage", callback);
  };
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const theme = useSyncExternalStore(subscribeToTheme, getStoredTheme, getServerTheme);
  const { data: session, status } = useSession();
  const setTheme = useCallback((value: ThemeChoice) => {
    window.localStorage.setItem("social-inbox-theme", value);
    window.dispatchEvent(new Event("social-inbox-theme-change"));
  }, []);

  useEffect(() => {
    if (status !== "authenticated") return;
    let active = true;
    const userId = session?.user?.id;
    if (!userId) return;
    if (getSavedTheme() === null) {
      try {
        const localSettings = readLocalSettings(userId);
        if (localSettings) setTheme(localSettings.theme);
      } catch {
        // Continue with the browser/system default if device storage is unavailable.
      }
    }

    const applySettings = (settings: AppSettings) => {
      setTheme(settings.theme);
      window.localStorage.setItem("social-inbox-cache-enabled", String(settings.cacheEnabled));
      window.localStorage.setItem("social-inbox-avatar-style", settings.avatarStyle);
      window.dispatchEvent(new Event("social-inbox-avatar-style-change"));
    };
    const refreshSettings = async () => {
      try {
        const syncedSettings = await syncPendingSettings(userId);
        if (!active) return;
        if (syncedSettings) {
          window.localStorage.setItem("social-inbox-settings-storage-available", "true");
          applySettings(syncedSettings);
          return;
        }
        if (hasPendingSettings(userId)) {
          return;
        }

        const response = await fetch("/api/settings", { cache: "no-store" });
        if (response.status === 503) {
          window.localStorage.setItem("social-inbox-settings-storage-available", "false");
          return;
        }
        if (!response.ok) return;
        const result = await response.json() as {
          settings?: unknown;
          storageAvailable?: boolean;
          themeSaved?: boolean;
        };
        if (!active || !isAppSettings(result.settings)) return;
        window.localStorage.setItem(
          "social-inbox-settings-storage-available",
          String(result.storageAvailable !== false),
        );
        let settingsToApply = result.settings;
        let savedTheme = getSavedTheme();
        if (savedTheme === null) {
          try {
            savedTheme = readLocalSettings(userId)?.theme ?? null;
          } catch {
            savedTheme = null;
          }
        }
        if (result.themeSaved === false && savedTheme !== null) {
          settingsToApply = saveLocalSettings(userId, { theme: savedTheme }, result.settings);
          if (result.storageAvailable !== false) {
            try {
              const syncedSettings = await syncPendingSettings(userId);
              if (!active) return;
              if (syncedSettings) settingsToApply = syncedSettings;
            } catch (cause) {
              console.error("Could not sync the saved theme preference:", cause);
            }
          }
        } else {
          storeLocalSettings(userId, result.settings);
        }
        if (!active) return;
        applySettings(settingsToApply);
      } catch {
        return;
      }
    };

    void refreshSettings();
    window.addEventListener("focus", refreshSettings);
    window.addEventListener("online", refreshSettings);
    const retryTimer = window.setInterval(() => void refreshSettings(), 5 * 60_000);
    return () => {
      active = false;
      window.removeEventListener("focus", refreshSettings);
      window.removeEventListener("online", refreshSettings);
      window.clearInterval(retryTimer);
    };
  }, [status, session?.user?.id, setTheme]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const root = document.documentElement;
    const previousTheme = root.dataset.theme;
    const previousColorScheme = root.style.colorScheme;
    const applyTheme = () => {
      const resolved = theme === "system" ? (media.matches ? "dark" : "light") : theme;
      root.dataset.theme = resolved;
      root.style.colorScheme = theme === "system" ? "light dark" : theme;
    };

    applyTheme();
    if (theme === "system") media.addEventListener("change", applyTheme);
    return () => {
      media.removeEventListener("change", applyTheme);
      if (previousTheme === undefined) delete root.dataset.theme;
      else root.dataset.theme = previousTheme;
      root.style.colorScheme = previousColorScheme;
    };
  }, [theme]);

  return (
    <ThemeContext.Provider value={{ theme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const value = useContext(ThemeContext);
  if (!value) throw new Error("useTheme must be used inside ThemeProvider.");
  return value;
}
