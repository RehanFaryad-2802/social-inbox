import { ArrowUpRight, Sparkles } from "lucide-react";
import Link from "next/link";
import PlatformIcon from "@/components/platform-icon";

const platforms = [
  { name: "YouTube", platform: "youtube" as const, href: "/api/connect/google" },
  { name: "Facebook", platform: "facebook" as const, href: "/api/connect/facebook" },
  { name: "Instagram", platform: "instagram" as const, href: "/api/connect/facebook" },
];

export default function ConnectAccountsEmptyState({
  destination,
}: {
  destination: "posts" | "inbox";
}) {
  return (
    <section className="app-card mx-auto w-full max-w-3xl p-5 text-center sm:p-8">
      <span className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
        <Sparkles className="h-6 w-6" aria-hidden="true" />
      </span>
      <h2 className="mt-4 text-lg font-bold text-[var(--foreground)] sm:text-xl">
        Your Social Inbox starts here
      </h2>
      <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-[var(--muted)]">
        Connect a social account to bring your {destination === "posts" ? "posts and comments" : "messages and comments"} into one place. You can connect more accounts any time.
      </p>
      <div className="mt-5 grid gap-2 sm:grid-cols-3">
        {platforms.map(({ name, platform, href }) => (
          <a
            key={platform}
            href={href}
            className="inline-flex min-w-0 items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-3 text-sm font-semibold text-[var(--foreground)] shadow-sm transition hover:border-emerald-600 hover:bg-[var(--surface-muted)]"
          >
            <span className="flex min-w-0 items-center gap-2">
              <PlatformIcon platform={platform} className="h-5 w-5 shrink-0" />
              <span className="truncate">Connect {name}</span>
            </span>
            <ArrowUpRight className="h-4 w-4 shrink-0 text-[var(--muted)]" aria-hidden="true" />
          </a>
        ))}
      </div>
      <p className="mt-4 text-xs text-[var(--muted)]">
        Already connected?{" "}
        <Link href="/profile#profile-connections" className="font-semibold text-emerald-700 underline underline-offset-2 dark:text-emerald-300">
          Manage your connections
        </Link>
      </p>
    </section>
  );
}
