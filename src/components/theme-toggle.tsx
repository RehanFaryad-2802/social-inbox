"use client";

import { useState } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "@/components/theme-provider";
import type { ThemeChoice } from "@/components/theme-provider";
import { useSession } from "next-auth/react";
import { saveLocalSettings } from "@/lib/client-settings";

const choices: Array<{ value: ThemeChoice; label: string }> = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
];

export default function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  const { data: session, status } = useSession();
  const [deviceOnly, setDeviceOnly] = useState(
    () => typeof window !== "undefined" &&
      window.localStorage.getItem("social-inbox-settings-storage-available") === "false",
  );
  const [error, setError] = useState("");
  const Icon = theme === "light" ? Sun : theme === "dark" ? Moon : Monitor;

  async function changeTheme(value: ThemeChoice) {
    setTheme(value);
    if (status !== "authenticated") return;
    if (window.localStorage.getItem("social-inbox-settings-storage-available") === "false") {
      try {
        if (session?.user?.id) saveLocalSettings(session.user.id, { theme: value });
        setDeviceOnly(true);
        setError("");
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Could not save your theme preference.");
      }
      return;
    }
    try {
      const response = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ theme: value }),
      });
      if (response.status === 503 && session?.user?.id) {
        saveLocalSettings(session.user.id, { theme: value });
        window.localStorage.setItem("social-inbox-settings-storage-available", "false");
        setDeviceOnly(true);
        setError("");
        return;
      }
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.error || "Could not save your theme preference.");
      }
      setDeviceOnly(false);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save your theme preference.");
    }
  }

  return (
    <label className="inline-flex h-10 items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-sm text-[var(--foreground)]">
      <Icon className="h-4 w-4" aria-hidden="true" />
      <span className="sr-only">Theme</span>
      <select
        aria-label="Theme"
        value={theme}
        onChange={(event) => void changeTheme(event.target.value as ThemeChoice)}
        className="cursor-pointer bg-transparent text-sm text-[var(--foreground)] outline-none"
      >
        {choices.map((choice) => (
          <option key={choice.value} value={choice.value}>
            {choice.label}
          </option>
        ))}
      </select>
      {deviceOnly && <span className="text-[10px] text-[var(--muted)]">Settings saved on this device only</span>}
      {error && <span className="sr-only">{error}</span>}
    </label>
  );
}
