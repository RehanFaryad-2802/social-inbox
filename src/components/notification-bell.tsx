"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell } from "lucide-react";
import { useSession } from "next-auth/react";
import PlatformIcon from "@/components/platform-icon";
import type { PlatformName } from "@/lib/platforms/types";

type Notification = {
  id: string;
  platform: PlatformName;
  message_id: string;
  message_text: string;
  sender_name: string;
  conversation_id: string;
  created_at: string;
};

type NotificationState = {
  userId: string;
  notifications: Notification[];
  unreadCount: number;
};

function timeAgo(value: string, now: number) {
  const elapsed = Math.max(0, now - Date.parse(value));
  if (!Number.isFinite(elapsed)) return "";
  const minutes = Math.floor(elapsed / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export default function NotificationBell() {
  const { data: session } = useSession();
  const router = useRouter();
  const userId = session?.user?.id;
  const [notificationState, setNotificationState] = useState<NotificationState | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [now, setNow] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const notifications = notificationState && notificationState.userId === userId
    ? notificationState.notifications
    : [];
  const unreadCount = notificationState && notificationState.userId === userId
    ? notificationState.unreadCount
    : 0;

  useEffect(() => {
    if (!userId) return;

    let active = true;
    const loadNotifications = async () => {
      try {
        const response = await fetch("/api/notifications", { cache: "no-store" });
        const result = await response.json() as {
          notifications?: Notification[];
          unreadCount?: number;
          error?: string;
        };
        if (!response.ok) throw new Error(result.error || "Notifications could not be loaded.");
        if (active && Array.isArray(result.notifications)) {
          setNotificationState({
            userId,
            notifications: result.notifications,
            unreadCount: Number.isSafeInteger(result.unreadCount) &&
                (result.unreadCount ?? -1) >= 0
              ? result.unreadCount ?? result.notifications.length
              : result.notifications.length,
          });
          setError("");
        }
      } catch (loadError) {
        if (active) {
          const message = loadError instanceof Error ? loadError.message : "Notifications could not be loaded.";
          setError(message);
          console.error(message, loadError);
        }
      }
    };

    void loadNotifications();
    const interval = window.setInterval(() => void loadNotifications(), 30_000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [userId]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  useEffect(() => {
    const timeout = window.setTimeout(() => setNow(Date.now()), 0);
    const interval = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => {
      window.clearTimeout(timeout);
      window.clearInterval(interval);
    };
  }, []);

  if (!userId) return null;
  const activeUserId = userId;

  async function openNotification(notification: Notification) {
    setError("");
    try {
      const response = await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: notification.id }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || "Could not mark this notification as read.");
      setNotificationState((current) => {
        if (!current || current.userId !== activeUserId) return current;
        return {
          ...current,
          notifications: current.notifications.filter((item) => item.id !== notification.id),
          unreadCount: Math.max(0, current.unreadCount - 1),
        };
      });
      setOpen(false);
      router.push(
        `/inbox?notificationPlatform=${encodeURIComponent(notification.platform)}&notificationConversation=${encodeURIComponent(notification.conversation_id)}`,
      );
    } catch (actionError) {
      const message = actionError instanceof Error
        ? actionError.message
        : "Could not mark this notification as read.";
      setError(message);
    }
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-label={notifications.length ? `Notifications, ${notifications.length} unread` : "Notifications"}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className={`relative inline-flex h-10 w-10 items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 ${open ? "bg-[var(--surface-muted)]" : ""}`}
      >
        <Bell className="h-5 w-5" aria-hidden="true" />
        {unreadCount > 0 && (
          <span className="absolute right-0 top-0 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[9px] font-bold leading-none text-white">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>
      {open && (
        <section
          role="dialog"
          aria-label="Unread notifications"
          className="absolute right-0 top-12 z-[60] w-[min(92vw,380px)] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--foreground)] shadow-xl"
        >
          <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
            <h2 className="text-sm font-semibold">Notifications</h2>
            <span className="text-xs text-[var(--muted)]">{unreadCount} unread</span>
          </div>
          {error && <p role="alert" className="px-4 py-3 text-xs text-rose-700">{error}</p>}
          <div className="max-h-[min(70vh,460px)] overflow-y-auto">
            {notifications.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-[var(--muted)]">
                You&apos;re all caught up.
              </p>
            ) : notifications.map((notification) => (
              <button
                key={notification.id}
                type="button"
                onClick={() => void openNotification(notification)}
                className="flex w-full items-start gap-3 border-b border-[var(--border)] px-4 py-3 text-left hover:bg-[var(--surface-muted)]"
              >
                <PlatformIcon platform={notification.platform} className="mt-0.5 h-5 w-5 shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-semibold">{notification.sender_name}</span>
                    <time className="shrink-0 text-[11px] text-[var(--muted)]" dateTime={notification.created_at}>
                      {now > 0 ? timeAgo(notification.created_at, now) : ""}
                    </time>
                  </span>
                  <span className="mt-0.5 inline-flex items-center gap-1.5 text-[11px] capitalize text-[var(--muted)]">
                    <PlatformIcon platform={notification.platform} className="h-3.5 w-3.5" />
                    {notification.platform}
                  </span>
                  <span className="mt-1 line-clamp-2 block text-sm text-[var(--muted)]">
                    {notification.message_text}
                  </span>
                </span>
                <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-blue-600" aria-label="Unread" />
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
