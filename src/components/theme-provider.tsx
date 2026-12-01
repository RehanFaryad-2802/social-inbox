"use client";

import { createContext, useCallback, useContext, useEffect, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { useSession } from "next-auth/react";

export type ThemeChoice = "light" | "dark" | "system";

type ThemeContextValue = {
  theme: ThemeChoice;
  setTheme: (theme: ThemeChoice) => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

function getStoredTheme(): ThemeChoice {
  if (typeof window === "undefined") return "light";
  const saved = window.localStorage.getItem("social-inbox-theme");
  return saved === "light" || saved === "dark" || saved === "system" ? saved : "light";
}

function getServerTheme(): ThemeChoice {
  return "light";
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
    void fetch("/api/settings", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) return;
        const result = await response.json();
        if (active && (result.settings?.theme === "light" ||
          result.settings?.theme === "dark" ||
          result.settings?.theme === "system")) {
          window.localStorage.setItem(
            "social-inbox-settings-storage-available",
            String(result.storageAvailable !== false),
          );
          setTheme(result.settings.theme);
          if (typeof result.settings.avatarStyle === "string") {
            window.localStorage.setItem("social-inbox-avatar-style", result.settings.avatarStyle);
            window.dispatchEvent(new Event("social-inbox-avatar-style-change"));
          }
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [status, session?.user?.id, setTheme]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const applyTheme = () => {
      const resolved = theme === "system" ? (media.matches ? "dark" : "light") : theme;
      document.documentElement.dataset.theme = resolved;
      document.documentElement.style.colorScheme = resolved;
    };

    applyTheme();
    if (theme === "system") media.addEventListener("change", applyTheme);
    return () => media.removeEventListener("change", applyTheme);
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
