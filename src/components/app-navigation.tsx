"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import ThemeToggle from "@/components/theme-toggle";

export default function AppNavigation({ email }: { email?: string | null }) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  const tabs = [
    { href: "/", label: "Posts", icon: "LayoutDashboard" },
    { href: "/inbox", label: "Inbox", icon: "MessageCircle" },
    { href: "/connections", label: "Connections", icon: "Link" },
    { href: "/settings", label: "Settings", icon: "Settings" },
  ];

  // Initialize mobile state on mount
  useEffect(() => {
    setMobileOpen(window.innerWidth < 640);
  }, []);

  useEffect(() => {
    const handleResize = () => {
      setMobileOpen(window.innerWidth < 640);
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  return (
    <div>
      <header className="border-b border-slate-200 bg-white/90 backdrop-blur-sm shadow-sm">
        <div className="mx-auto max-w-2xl flex flex-col sm:flex-row items-center justify-between gap-3 px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <Link href="/" className="shrink-0 text-xl font-bold text-slate-950 hover:text-accent transition-colors">
              Social Inbox
            </Link>
          </div>

          {/* Mobile menu toggle button */}
          <button
            onClick={() => setMobileOpen(true)}
            aria-label="Open menu"
            className="sm:hidden rounded-lg p-2 text-slate-500 hover:text-slate-700 transition-colors"
          >
            <svg
              className="h-5 w-5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <line x1="3" y1="6" x2="21" y2="6"></line>
              <line x1="3" y1="12" x2="21" y2="12"></line>
              <line x1="3" y1="18" x2="21" y2="18"></line>
            </svg>
          </button>
        </div>
      </header>

      {/* Mobile bottom navigation - visible on mobile */}
      {window.innerWidth < 640 && (
        <nav
          className="fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-slate-200 shadow-lg mobile-nav-height"
          aria-label="Main navigation"
        >
          <div className="flex items-center justify-around px-2 py-1">
            {tabs.map((tab) => {
              const active = pathname === tab.href;
              return (
                <Link
                  key={tab.href}
                  href={tab.href}
                  aria-current={active ? "page" : undefined}
                  className={`flex flex-col items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors ${active
                    ? "text-accent"
                    : "text-slate-500 hover:text-accent"}
                 `}
                >
                  <svg
                    className={`h-5 w-5 ${active ? "text-accent" : "text-slate-400"} mb-1`}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M3 3v18"></path>
                    <path d="M21 3v18"></path>
                    <path d="M3 15h18"></path>
                  </path>
                </svg>
                <span className="capitalize text-xs/{active ? "font-medium" : "text-slate-500"}">{tab.label}</span>
              </button>
            })}
          </div>
        </nav>
      )}

      {/* Desktop navigation - visible on larger screens */}
      {window.innerWidth >= 640 && (
        <nav className="flex items-center gap-2 sm:flex" aria-label="Main navigation">
          {tabs.map((tab) => {
            const active = pathname === tab.href;
            return (
              <Link
                key={tab.href}
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={`nav-link ${active ? "bg-accent text-white" : ""} relative`}
              >
                <svg
                  className={`h-4 w-4 ${active ? "invert" : "slate-500"} mr-1`}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  {tab.label === "Posts"
                    ? `<path d="M3 3v18a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5"></path>`
                    : tab.label === "Inbox"
                    ? `<path d="M14 2H6a2 2 0 0 0-2 2v7"></path>
                        <path d="M16 2h5v20h-5V7a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7"></path>`
                    : tab.label === "Connections"
                    ? `<path d="M21 3v18a2 2 0 0 0-2-2h-6l-2-8H5a2 2 0 0 0-2 2v8"></path>`
                    : `<path d="M3 3v18a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5"></path>`
                  }
                </svg>
                <span className="hidden sm:text-xs">{tab.label}</span>
              </Link>
            );
          })}
        </nav>
      )}

      {/* Full-screen mobile menu when opened */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 bg-white/90 backdrop-blur-sm left-0 transform translate-x-full duration-300 ease-out sm:transform-none">
          <div className="h-full w-full flex flex-col pt-20 px-4 sm:px-6">
            <button
              onClick={() => setMobileOpen(false)}
              aria-label="Close menu"
              className="absolute top-4 right-4 rounded-full p-1 hover:bg-slate-100 transition-colors"
            >
              <svg
                className="h-5 w-5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <line x1="18" y1="6" x2="6" y2="18"></line>
                <line x1="6" y1="6" x2="18" y2="18"></line>
              </svg>
            </button>
            {tabs.map((tab) => {
              const active = pathname === tab.href;
              return (
                <div
                  key={tab.href}
                  className="py-3 px-2 rounded-md hover:bg-slate-50 transition-colors"
                >
                  <Link
                    href={tab.href}
                    aria-current={active ? "page" : undefined}
                    className={`block px-3 py-2 rounded text-lg font-medium text-slate-950 ${active
                      ? "bg-accent text-white"
                      : "text-slate-600 hover:text-accent"}
                    }`}
                  >
                    {tab.label}
                  </Link>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
