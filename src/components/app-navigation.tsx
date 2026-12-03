"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import { Inbox, LayoutGrid, Settings } from "lucide-react";
import Avatar from "@/components/avatar";

const tabs = [
  { href: "/", label: "Posts", icon: LayoutGrid },
  { href: "/inbox", label: "Inbox", icon: Inbox },
];

export default function AppNavigation() {
  const pathname = usePathname();
  const { data: session } = useSession();
  const name = session?.user?.name || "Profile";

  return (
    <>
      <header className="app-header sticky top-0 z-40 border-b border-[var(--border)] bg-[var(--surface)]/95 shadow-sm backdrop-blur">
        <div className="mx-auto flex h-[52px] max-w-7xl items-center justify-between px-4">
          <Link href="/" className="truncate text-base font-bold tracking-tight text-[var(--foreground)]">
            Social Inbox
          </Link>
          <div className="flex items-center gap-1">
            <Link
              href="/settings"
              aria-label="Settings"
              title="Settings"
              className={`inline-flex h-10 w-10 items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--foreground)] ${pathname === "/settings" ? "bg-[var(--surface-muted)] text-[var(--foreground)]" : ""}`}
            >
              <Settings className="h-5 w-5" aria-hidden="true" />
            </Link>
            <Link
              href="/profile"
              aria-label="Profile"
              title="Profile"
              className={`inline-flex h-10 w-10 items-center justify-center rounded-full ring-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 ${pathname === "/profile" ? "ring-2 ring-emerald-600" : ""}`}
            >
              <Avatar
                name={name}
                src={session?.user?.image ?? undefined}
                className="h-8 w-8 text-xs"
              />
            </Link>
          </div>
        </div>
      </header>

      <nav className="app-bottom-nav fixed bottom-0 left-0 right-0 z-40 border-t border-[var(--border)] bg-[var(--surface)]/95 shadow-[0_-4px_16px_rgba(15,23,42,0.06)] backdrop-blur" aria-label="Main navigation">
        <div className="mx-auto flex h-14 max-w-lg items-center justify-around px-3">
          {tabs.map(({ href, label, icon: Icon }) => {
            const active = pathname === href || (href === "/inbox" && pathname.startsWith("/inbox/"));
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={`flex min-w-24 flex-col items-center justify-center gap-1 rounded-xl px-5 py-1 text-xs font-semibold ${active ? "text-emerald-700 dark:text-emerald-300" : "text-[var(--muted)] hover:text-[var(--foreground)]"}`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                {label}
              </Link>
            );
          })}
        </div>
      </nav>
    </>
  );
}
