"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import ThemeToggle from "@/components/theme-toggle";

export default function AppNavigation({ email }: { email?: string | null }) {
  const pathname = usePathname();
  const tabs = [
    { href: "/", label: "Posts" },
    { href: "/inbox", label: "Inbox" },
  ];

  return (
    <>
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex min-w-0 items-center gap-5">
            <Link href="/" className="shrink-0 text-lg font-bold text-slate-950">
              Social Inbox
            </Link>
            <nav className="hidden items-center gap-1 sm:flex" aria-label="Main navigation">
              {tabs.map((tab) => {
                const active = pathname === tab.href;
                return (
                  <Link
                    key={tab.href}
                    href={tab.href}
                    aria-current={active ? "page" : undefined}
                    className={`rounded-lg px-3 py-2 text-sm font-semibold ${
                      active
                        ? "bg-slate-950 text-white"
                        : "text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    {tab.label}
                  </Link>
                );
              })}
            </nav>
          </div>
          <div className="flex w-full min-w-0 flex-wrap items-center justify-end gap-2 sm:w-auto">
            {email && <span className="hidden max-w-48 truncate text-xs text-slate-500 md:block">{email}</span>}
            <ThemeToggle />
            <Link
              href="/connections"
              className="rounded-lg border border-slate-200 px-2 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 sm:px-3 sm:text-sm"
            >
              <span className="sm:hidden">Connections</span>
              <span className="hidden sm:inline">Manage connections</span>
            </Link>
            <Link
              href="/settings"
              className="rounded-lg border border-slate-200 px-2 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 sm:px-3 sm:text-sm"
            >
              Settings
            </Link>
          </div>
        </div>
      </header>
      <nav
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-2 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] sm:hidden"
        aria-label="Main navigation"
      >
        {tabs.map((tab) => {
          const active = pathname === tab.href;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? "page" : undefined}
              className={`py-3 text-center text-sm font-semibold ${
                active ? "text-blue-700" : "text-slate-500"
              }`}
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>
    </>
  );
}
