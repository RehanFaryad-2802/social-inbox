"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "@/components/theme-provider";
import type { ThemeChoice } from "@/components/theme-provider";
import { useSession } from "next-auth/react";

const choices: Array<{ value: ThemeChoice; label: string }> = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
];

export default function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  const { status } = useSession();
  const Icon = theme === "light" ? Sun : theme === "dark" ? Moon : Monitor;

  async function changeTheme(value: ThemeChoice) {
    setTheme(value);
    if (status !== "authenticated") return;
    if (window.localStorage.getItem("social-inbox-settings-storage-available") === "false") {
      return;
    }
    try {
      const response = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ theme: value }),
      });
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.error || "Could not save your theme preference.");
      }
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Could not save your theme preference.");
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
    </label>
  );
}
