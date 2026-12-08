"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import { useSession } from "next-auth/react";
import { readClientCache } from "@/lib/client-cache";
import type { InboxMessage } from "@/lib/platforms/types";

type InboxUnreadCache = {
  unreadCount?: number;
  messages?: InboxMessage[];
};

type UserUnreadCount = {
  userId: string;
  count: number;
};

type UnreadCountContextValue = {
  unreadCount: number;
  setUnreadCount: Dispatch<SetStateAction<number>>;
};

const UnreadCountContext = createContext<UnreadCountContextValue | null>(null);

function cachedUnreadCount(data: InboxUnreadCache) {
  if (typeof data.unreadCount === "number" && Number.isSafeInteger(data.unreadCount) && data.unreadCount >= 0) {
    return data.unreadCount;
  }
  if (!Array.isArray(data.messages)) return null;
  return data.messages.filter(
    (message) => !message.isRead && !(message.type === "dm" && message.senderName === "You"),
  ).length;
}

function isValidCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function useUnreadCount() {
  const context = useContext(UnreadCountContext);
  if (!context) throw new Error("useUnreadCount must be used within UnreadCountProvider.");
  return context;
}

export default function UnreadCountProvider({ children }: { children: ReactNode }) {
  const { data: session } = useSession();
  const userId = session?.user?.id;
  const [userCount, setUserCount] = useState<UserUnreadCount | null>(null);
  const unreadCount = userCount && userCount.userId === userId ? userCount.count : 0;

  const setUnreadCount = useCallback<Dispatch<SetStateAction<number>>>((update) => {
    if (!userId) return;
    setUserCount((current) => {
      const currentCount = current?.userId === userId ? current.count : 0;
      const nextCount = typeof update === "function" ? update(currentCount) : update;
      return isValidCount(nextCount) ? { userId, count: nextCount } : current;
    });
  }, [userId]);

  useEffect(() => {
    if (!userId) {
      return;
    }

    let active = true;
    let cacheReadComplete = false;
    let hasLocalCache = false;
    let localCacheUpdateTimer: number | undefined;
    const localCacheKey = `social-inbox-unread-count:${userId}`;

    try {
      const cacheEnabled = window.localStorage.getItem("social-inbox-cache-enabled") !== "false";
      if (cacheEnabled) {
        const cachedValue = window.localStorage.getItem(localCacheKey);
        if (cachedValue !== null) {
          const parsedCount = Number(cachedValue);
          if (isValidCount(parsedCount)) {
            hasLocalCache = true;
            localCacheUpdateTimer = window.setTimeout(() => {
              if (active) setUserCount({ userId, count: parsedCount });
            }, 0);
          } else {
            console.error("The cached inbox unread count was invalid.");
          }
        }
      }
    } catch (error) {
      console.error("Could not read the cached inbox unread count:", error);
    }

    const refreshLiveCount = async () => {
      try {
        const response = await fetch("/api/inbox?summary=1", { cache: "no-store" });
        const result = await response.json() as { unreadCount?: number; error?: string };
        if (!response.ok) throw new Error(result.error || "Could not load unread inbox count.");
        if (!isValidCount(result.unreadCount)) {
          throw new Error("The inbox unread count response was invalid.");
        }
        if (active) setUserCount({ userId, count: result.unreadCount });
      } catch (error) {
        console.error("Could not refresh unread inbox count:", error);
      }
    };

    const loadCacheThenRefresh = async () => {
      try {
        const cacheEnabled = window.localStorage.getItem("social-inbox-cache-enabled") !== "false";
        if (cacheEnabled) {
          const cached = await readClientCache<InboxUnreadCache>(userId, "inbox");
          const cachedCount = cached ? cachedUnreadCount(cached.data) : null;
          if (active && !hasLocalCache && cachedCount !== null) {
            setUserCount({ userId, count: cachedCount });
          }
        }
      } catch (error) {
        console.error("Could not read the cached inbox summary:", error);
      }
      cacheReadComplete = true;
      if (active && document.visibilityState === "visible") void refreshLiveCount();
    };

    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible" && cacheReadComplete) {
        void refreshLiveCount();
      }
    };

    void loadCacheThenRefresh();
    const intervalId = window.setInterval(() => {
      if (cacheReadComplete && document.visibilityState === "visible") {
        void refreshLiveCount();
      }
    }, 60_000);
    document.addEventListener("visibilitychange", refreshWhenVisible);

    return () => {
      active = false;
      if (localCacheUpdateTimer !== undefined) window.clearTimeout(localCacheUpdateTimer);
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [userId]);

  useEffect(() => {
    if (!userId || !userCount || userCount.userId !== userId) return;
    try {
      if (window.localStorage.getItem("social-inbox-cache-enabled") !== "false") {
        window.localStorage.setItem(
          `social-inbox-unread-count:${userId}`,
          String(userCount.count),
        );
      }
    } catch (error) {
      console.error("Could not save the cached inbox unread count:", error);
    }
  }, [userCount, userId]);

  const value = useMemo(
    () => ({ unreadCount, setUnreadCount }),
    [setUnreadCount, unreadCount],
  );

  return (
    <UnreadCountContext.Provider value={value}>
      {children}
    </UnreadCountContext.Provider>
  );
}
