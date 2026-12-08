"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut, useSession } from "next-auth/react";
import {
  CircleHelp,
  BarChart3,
  CreditCard,
  FilePlus2,
  Info,
  LayoutGrid,
  Inbox,
  Link2,
  LogOut,
  Menu,
  Settings,
  Shield,
  UserRound,
  X,
} from "lucide-react";
import Avatar from "@/components/avatar";
import NotificationBell from "@/components/notification-bell";
import { useUnreadCount } from "@/components/unread-count-provider";
import { resetScrollLock, useScrollLock } from "@/lib/use-scroll-lock";

const tabs = [
  { href: "/", label: "Posts", icon: LayoutGrid },
  { href: "/create", label: "Create", icon: FilePlus2 },
  { href: "/inbox", label: "Inbox", icon: Inbox },
];

const accountLinks = [
  { href: "/create", label: "Create post", icon: FilePlus2 },
  { href: "/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/profile", label: "Profile", icon: UserRound },
  { href: "/pricing", label: "Plans", icon: CreditCard },
  { href: "/settings", label: "Settings", icon: Settings },
  { href: "/connections", label: "Connections", icon: Link2 },
  { href: "/help", label: "Help", icon: CircleHelp },
  { href: "/notices", label: "Notices & Info", icon: Info },
];

export default function AppNavigation() {
  const pathname = usePathname();
  const { data: session, status } = useSession();
  const { unreadCount: inboxUnreadCount } = useUnreadCount();
  const [accountPanelOpen, setAccountPanelOpen] = useState(false);
  const [landingMenuOpen, setLandingMenuOpen] = useState(false);
  const panelRef = useRef<HTMLElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const previousPath = useRef(pathname);
  const name = session?.user?.name || "Profile";
  const email = session?.user?.email || "";
  useScrollLock(accountPanelOpen);

  useEffect(() => {
    if (previousPath.current === pathname) return;
    previousPath.current = pathname;
    resetScrollLock();
    const frame = requestAnimationFrame(() => setAccountPanelOpen(false));
    return () => cancelAnimationFrame(frame);
  }, [pathname]);

  useEffect(() => {
    if (!accountPanelOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setAccountPanelOpen(false);
        requestAnimationFrame(() => triggerRef.current?.focus());
        return;
      }

      if (event.key !== "Tab" || !panelRef.current) return;
      const focusable = panelRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled])',
      );
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (
        target instanceof Node &&
        !panelRef.current?.contains(target) &&
        !triggerRef.current?.contains(target)
      ) {
        setAccountPanelOpen(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown, true);
    requestAnimationFrame(() => panelRef.current?.querySelector<HTMLElement>("a")?.focus());
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [accountPanelOpen]);

  const closePanel = () => setAccountPanelOpen(false);
  if (pathname === "/" && status === "unauthenticated") {
    return (
      <header className="app-header landing-header">
        <div className="landing-header-inner">
          <Link href="/" className="landing-header-brand">Social Inbox</Link>
          <button
            type="button"
            className="landing-header-menu"
            aria-label={landingMenuOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={landingMenuOpen}
            aria-controls="landing-header-nav"
            onClick={() => setLandingMenuOpen((open) => !open)}
          >
            {landingMenuOpen
              ? <X className="h-5 w-5" aria-hidden="true" />
              : <Menu className="h-5 w-5" aria-hidden="true" />}
          </button>
          <nav
            id="landing-header-nav"
            aria-label="Landing page"
            className={`landing-header-nav${landingMenuOpen ? " is-open" : ""}`}
          >
            <a href="#features" onClick={() => setLandingMenuOpen(false)}>Features</a>
            <a href="#platforms" onClick={() => setLandingMenuOpen(false)}>Platforms</a>
            <a href="#plans" onClick={() => setLandingMenuOpen(false)}>Plans</a>
            <a href="#how-it-works" onClick={() => setLandingMenuOpen(false)}>How it works</a>
            <a href="#faq" onClick={() => setLandingMenuOpen(false)}>FAQ</a>
            <Link href="/privacy" onClick={() => setLandingMenuOpen(false)}>Privacy</Link>
            <a className="landing-header-signin" href="#sign-in" onClick={() => setLandingMenuOpen(false)}>Sign in</a>
          </nav>
        </div>
      </header>
    );
  }

  const accountPanel = accountPanelOpen && typeof document !== "undefined"
    ? createPortal(
        <div className="fixed inset-0 z-[70]" aria-label="Account panel">
          <div className="absolute inset-0 bg-slate-950/35" aria-hidden="true" />
          <aside
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-label="Account menu"
            className="account-panel fixed right-0 top-[52px] bottom-[calc(56px+env(safe-area-inset-bottom))] flex w-[min(88vw,360px)] flex-col overflow-y-auto border-l border-[var(--border)] bg-[var(--surface)] p-4 text-[var(--foreground)] shadow-2xl md:bottom-auto md:right-4 md:top-[60px] md:max-h-[calc(100dvh-76px)] md:rounded-2xl md:border"
          >
            <div className="flex min-w-0 items-center gap-3 border-b border-[var(--border)] pb-4">
              <Avatar name={name} src={session?.user?.image ?? undefined} className="h-12 w-12 shrink-0 text-sm" />
              <div className="min-w-0">
                <p className="truncate font-semibold">{name}</p>
                <p className="truncate text-sm text-[var(--muted)]">{email || "No email available"}</p>
              </div>
            </div>

            <nav aria-label="Account navigation" className="space-y-1 py-3">
              {accountLinks.map(({ href, label, icon: Icon }) => (
                <Link
                  key={href}
                  href={href}
                  onClick={closePanel}
                  aria-current={pathname === href ? "page" : undefined}
                  className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium hover:bg-[var(--surface-muted)]"
                >
                  <Icon className="h-4 w-4 text-[var(--muted)]" aria-hidden="true" />
                  {label}
                </Link>
              ))}
            </nav>

            <nav aria-label="Privacy and legal" className="space-y-1 border-t border-[var(--border)] py-3">
              <Link href="/privacy" onClick={closePanel} className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium hover:bg-[var(--surface-muted)]">
                <Shield className="h-4 w-4 text-[var(--muted)]" aria-hidden="true" /> Privacy
              </Link>
              <Link href="/terms" onClick={closePanel} className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium hover:bg-[var(--surface-muted)]">
                Terms
              </Link>
              <Link href="/data-deletion" onClick={closePanel} className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium hover:bg-[var(--surface-muted)]">
                Data deletion
              </Link>
            </nav>

            {session && (
              <div className="mt-auto border-t border-[var(--border)] pt-3">
                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm("Are you sure you want to log out?")) {
                      closePanel();
                      void signOut({ callbackUrl: "/" });
                    }
                  }}
                  className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-semibold text-rose-700 hover:bg-rose-50"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" /> Log out
                </button>
              </div>
            )}
          </aside>
        </div>,
        document.body,
      )
    : null;

  return (
    <>
      <header className="app-header sticky top-0 z-40 border-b border-[var(--border)] bg-[var(--surface)]/95 shadow-sm backdrop-blur">
        <div className="mx-auto flex h-[52px] max-w-7xl items-center justify-between px-4">
          <Link href="/" className="truncate text-base font-bold tracking-tight text-[var(--foreground)]">
            Social Inbox
          </Link>
          <div className="flex items-center gap-1">
            <NotificationBell />
            <button
              ref={triggerRef}
              type="button"
              aria-label="Open account menu"
              aria-haspopup="dialog"
              aria-expanded={accountPanelOpen}
              onClick={() => setAccountPanelOpen((open) => !open)}
              className={`inline-flex h-10 w-10 items-center justify-center rounded-full ring-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 ${accountPanelOpen ? "ring-2 ring-emerald-600" : ""}`}
            >
              <Avatar
                name={name}
                src={session?.user?.image ?? undefined}
                className="h-8 w-8 text-xs"
              />
            </button>
          </div>
        </div>
      </header>
      {accountPanel}

      <nav className="app-bottom-nav fixed bottom-0 left-0 right-0 z-40 border-t border-[var(--border)] bg-[var(--surface)]/95 shadow-[0_-4px_16px_rgba(15,23,42,0.06)] backdrop-blur" aria-label="Main navigation">
        <div className="mx-auto flex h-14 max-w-lg items-center justify-around px-3">
          {tabs.map(({ href, label, icon: Icon }) => {
            const active = pathname === href || (href === "/inbox" && pathname.startsWith("/inbox/"));
            const showUnreadBadge = href === "/inbox" && inboxUnreadCount > 0;
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                aria-label={showUnreadBadge ? `Inbox, ${inboxUnreadCount} unread messages` : label}
                className={`flex min-w-24 flex-col items-center justify-center gap-1 rounded-xl px-5 py-1 text-xs font-semibold ${active ? "text-emerald-700 dark:text-emerald-300" : "text-[var(--muted)] hover:text-[var(--foreground)]"}`}
              >
                <span className="relative inline-flex">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                  {showUnreadBadge && (
                    <span className="absolute -right-2 -top-2 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[9px] font-bold leading-none text-white">
                      {inboxUnreadCount > 99 ? "99+" : inboxUnreadCount}
                    </span>
                  )}
                </span>
                <span>{label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </>
  );
}
