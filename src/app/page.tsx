"use client";

import Link from "next/link";
import { useSession } from "next-auth/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Archive,
  AlertCircle,
  ChevronDown,
  ExternalLink,
  Menu,
  MessageCircle,
  MoreHorizontal,
  Copy,
  Heart,
  EyeOff,
  Trash2,
  RefreshCw,
  Search,
  Send,
  Star,
  X,
} from "lucide-react";
import type { InboxMessage, InboxReply, PlatformName } from "@/lib/platforms/types";
import ThemeToggle from "@/components/theme-toggle";

type InboxResponse = {
  messages: InboxMessage[];
  connected: PlatformName[];
  errors: Array<{
    platform: PlatformName;
    message: string;
    kind?: "notice";
    reconnect?: boolean;
  }>;
  stateError?: string;
};
type SavedReply = { id: string; text: string };
type MessageAction = "hide" | "delete" | "like";

type PlatformFilter = "all" | PlatformName;
type TypeFilter = "all" | "comment" | "dm";
type ReadFilter = "all" | "unread";
type StatusFilter = "inbox" | "starred" | "done";
type StateAction = "read" | "star" | "unstar" | "done" | "undone" | "replied";
type DateFilter = "all" | "today" | "7days" | "30days";
type SortOrder = "newest" | "oldest";

const platformFilters: PlatformFilter[] = ["all", "youtube", "facebook", "instagram"];
const typeFilters: TypeFilter[] = ["all", "comment", "dm"];
const readFilters: ReadFilter[] = ["all", "unread"];
const statusFilters: StatusFilter[] = ["inbox", "starred", "done"];
const dateFilters: Array<{ value: DateFilter; label: string }> = [
  { value: "all", label: "Any time" },
  { value: "today", label: "Today" },
  { value: "7days", label: "7 days" },
  { value: "30days", label: "30 days" },
];

function PlatformIcon({ platform, className = "h-4 w-4" }: { platform: PlatformName; className?: string }) {
  if (platform === "youtube") {
    return <span className={`${className} inline-flex items-center justify-center rounded-sm bg-red-600 text-[8px] font-bold text-white`}>YT</span>;
  }
  if (platform === "instagram") {
    return <span className={`${className} inline-flex items-center justify-center rounded-md bg-gradient-to-br from-purple-600 via-pink-500 to-orange-400 text-[9px] font-bold text-white`}>IG</span>;
  }
  return <span className={`${className} inline-flex items-center justify-center rounded-full bg-blue-600 text-[10px] font-bold text-white`}>f</span>;
}

export default function Home() {
  const { data: session, status } = useSession();
  const [data, setData] = useState<InboxResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [platformFilter, setPlatformFilter] = useState<PlatformFilter>("all");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [readFilter, setReadFilter] = useState<ReadFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("inbox");
  const [dateFilter, setDateFilter] = useState<DateFilter>("all");
  const [sortOrder, setSortOrder] = useState<SortOrder>("newest");
  const [stateActionError, setStateActionError] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [currentTime, setCurrentTime] = useState(0);
  const [savedReplies, setSavedReplies] = useState<SavedReply[]>([]);
  const [newSavedReply, setNewSavedReply] = useState("");
  const [savedReplyError, setSavedReplyError] = useState("");
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [openActions, setOpenActions] = useState<Record<string, boolean>>({});
  const [selectedMessageKey, setSelectedMessageKey] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);
  const messageElements = useRef(new Map<string, HTMLElement>());
  const [replyText, setReplyText] = useState<Record<string, string>>({});
  const [replyOpen, setReplyOpen] = useState<Record<string, boolean>>({});
  const [expandedText, setExpandedText] = useState<Record<string, boolean>>({});
  const [replying, setReplying] = useState<Record<string, boolean>>({});
  const [replyStatus, setReplyStatus] = useState<Record<string, string>>({});
  const [openReplies, setOpenReplies] = useState<Record<string, boolean>>({});

  async function updateMessageState(message: InboxMessage, action: StateAction) {
    const field =
      action === "star" || action === "unstar"
        ? "isStarred"
        : action === "done" || action === "undone"
          ? "isDone"
          : action === "replied"
            ? "isReplied"
            : "isRead";
    const nextValue =
      action === "star" || action === "done" || action === "replied" || action === "read";
    const previousValue = message[field] ?? false;
    setData((current) =>
      current && {
        ...current,
        messages: current.messages.map((item) =>
          item.platform === message.platform && item.id === message.id
            ? { ...item, [field]: nextValue }
            : item,
        ),
      },
    );
    setStateActionError("");
    try {
      const response = await fetch("/api/inbox/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          items: [{ platform: message.platform, id: message.id }],
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not save inbox status.");
    } catch (error) {
      setData((current) =>
        current && {
          ...current,
          messages: current.messages.map((item) =>
            item.platform === message.platform && item.id === message.id
              ? { ...item, [field]: previousValue }
              : item,
          ),
        },
      );
      setStateActionError(error instanceof Error ? error.message : "Could not save inbox status.");
    }
  }

  async function markAsRead(message: InboxMessage) {
    if (message.isRead) return;
    setData((current) =>
      current && {
        ...current,
        messages: current.messages.map((item) =>
          item.platform === message.platform && item.id === message.id
            ? { ...item, isRead: true }
            : item,
        ),
      },
    );
    setStateActionError("");
    try {
      const response = await fetch("/api/inbox/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "read",
          items: [{ platform: message.platform, id: message.id }],
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not save read status.");
    } catch (error) {
      setData((current) =>
        current && {
          ...current,
          messages: current.messages.map((item) =>
            item.platform === message.platform && item.id === message.id
              ? { ...item, isRead: false }
              : item,
          ),
        },
      );
      setStateActionError(error instanceof Error ? error.message : "Could not save read status.");
    }
  }

  async function markAllAsRead() {
    const unread = allMessages.filter((message) => !message.isRead);
    if (unread.length === 0) return;
    setData((current) =>
      current && {
        ...current,
        messages: current.messages.map((message) => ({ ...message, isRead: true })),
      },
    );
    setStateActionError("");
    try {
      const response = await fetch("/api/inbox/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: unread.map((message) => ({
            platform: message.platform,
            id: message.id,
          })),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not mark all items as read.");
    } catch (error) {
      setData((current) =>
        current && {
          ...current,
          messages: current.messages.map((message) =>
            unread.some(
              (item) => item.platform === message.platform && item.id === message.id,
            )
              ? { ...message, isRead: false }
              : message,
          ),
        },
      );
      setStateActionError(error instanceof Error ? error.message : "Could not mark all items as read.");
    }
  }

  const loadInbox = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/inbox", { cache: "no-store" });
      if (!response.ok) {
        setData((current) => ({
          messages: current?.messages ?? [],
          connected: current?.connected ?? [],
          errors: [{ platform: "youtube", message: "Please sign in again." }],
        }));
        return;
      }
      setData(await response.json());
      setLastUpdated(Date.now());
    } catch {
      setData((current) => ({
        messages: current?.messages ?? [],
        connected: current?.connected ?? [],
        errors: [{ platform: "youtube", message: "The inbox could not be reached." }],
      }));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (status === "authenticated") void loadInbox();
  }, [status, loadInbox]);

  useEffect(() => {
    if (status !== "authenticated") return;
    const timer = window.setInterval(() => void loadInbox(), 60_000);
    return () => window.clearInterval(timer);
  }, [status, loadInbox]);

  useEffect(() => {
    if (status !== "authenticated") return;
    let active = true;
    void fetch("/api/saved-replies", { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Could not load saved replies.");
        if (active) setSavedReplies(result.replies);
      })
      .catch((error: unknown) => {
        if (active) setSavedReplyError(error instanceof Error ? error.message : "Could not load saved replies.");
      });
    return () => {
      active = false;
    };
  }, [status]);

  useEffect(() => {
    const updateClock = () => setCurrentTime(Date.now());
    updateClock();
    const timer = window.setInterval(updateClock, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  async function sendReply(message: InboxMessage) {
    const key = `${message.platform}-${message.id}`;
    const text = replyText[key]?.trim();
    if (!text) return;

    setReplying((current) => ({ ...current, [key]: true }));
    setReplyStatus((current) => ({ ...current, [key]: "" }));
    try {
      const response = await fetch("/api/reply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, text }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "The reply could not be sent.");
      setReplyText((current) => ({ ...current, [key]: "" }));
      setReplyStatus((current) => ({ ...current, [key]: "Reply sent." }));
      void updateMessageState(message, "replied");
      if (message.type === "comment") {
        const reply: InboxReply = result.reply ?? {
          id: `local-${Date.now()}`,
          senderName: session?.user?.name || "You",
          senderPhoto: session?.user?.image || "",
          text,
          time: new Date().toISOString(),
          isMe: true,
        };
        setData((current) => current && ({
          ...current,
          messages: current.messages.map((item) =>
            item.id === message.id && item.platform === message.platform
              ? {
                  ...item,
                  replies: [...(item.replies ?? []), reply],
                }
              : item,
          ),
        }));
        setOpenReplies((current) => ({ ...current, [key]: true }));
      } else {
        await loadInbox();
      }
    } catch (error) {
      setReplyStatus((current) => ({
        ...current,
        [key]: error instanceof Error ? error.message : "The reply could not be sent.",
      }));
    } finally {
      setReplying((current) => ({ ...current, [key]: false }));
    }
  }

  async function saveReplyTemplate() {
    const text = newSavedReply.trim();
    if (!text) return;
    setSavedReplyError("");
    try {
      const response = await fetch("/api/saved-replies", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not save this reply.");
      setSavedReplies((current) => [result.reply, ...current]);
      setNewSavedReply("");
    } catch (error) {
      setSavedReplyError(error instanceof Error ? error.message : "Could not save this reply.");
    }
  }

  async function performMessageAction(message: InboxMessage, action: MessageAction) {
    const key = `${message.platform}-${message.id}`;
    if (action === "hide" || action === "delete") {
      const verb = action === "hide" ? "hide" : "delete";
      if (!window.confirm(`Are you sure you want to ${verb} this comment on ${message.platform}?`)) {
        return;
      }
    }

    setStateActionError("");
    try {
      const response = await fetch("/api/message-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, action }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || `Could not ${action} this comment.`);
      if (action === "hide" || action === "delete") {
        setData((current) =>
          current && {
            ...current,
            messages: current.messages.filter(
              (item) => item.platform !== message.platform || item.id !== message.id,
            ),
          },
        );
      } else {
        setReplyStatus((current) => ({ ...current, [key]: "Comment liked." }));
      }
      setOpenActions((current) => ({ ...current, [key]: false }));
    } catch (error) {
      setStateActionError(error instanceof Error ? error.message : `Could not ${action} this comment.`);
    }
  }

  const allMessages = useMemo(() => data?.messages ?? [], [data?.messages]);
  const platformMessages = useMemo(
    () => allMessages.filter((message) => platformFilter === "all" || message.platform === platformFilter),
    [allMessages, platformFilter],
  );
  const filtered = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase();
    const now = new Date(currentTime);
    const cutoff = dateFilter === "today"
      ? new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
      : dateFilter === "7days"
      ? now.getTime() - 7 * 24 * 60 * 60 * 1000
      : dateFilter === "30days"
        ? now.getTime() - 30 * 24 * 60 * 60 * 1000
        : undefined;
    return platformMessages.filter(
      (message) =>
      (statusFilter === "inbox" ? !message.isDone : statusFilter === "done" ? message.isDone : message.isStarred) &&
        (typeFilter === "all" || message.type === typeFilter) &&
        (readFilter === "all" || !message.isRead) &&
      (cutoff === undefined || (Date.parse(message.time) || 0) >= cutoff) &&
        (!query ||
          message.senderName.toLocaleLowerCase().includes(query) ||
          message.text.toLocaleLowerCase().includes(query)),
    ).sort((a, b) => {
      const difference = (Date.parse(a.time) || 0) - (Date.parse(b.time) || 0);
      return sortOrder === "newest" ? -difference : difference;
    });
  }, [currentTime, dateFilter, platformMessages, readFilter, searchQuery, sortOrder, statusFilter, typeFilter]);
  const platformCounts = useMemo(() => ({
    all: allMessages.length,
    youtube: allMessages.filter((message) => message.platform === "youtube").length,
    facebook: allMessages.filter((message) => message.platform === "facebook").length,
    instagram: allMessages.filter((message) => message.platform === "instagram").length,
  }), [allMessages]);
  const typeCounts = useMemo(() => ({
    all: platformMessages.length,
    comment: platformMessages.filter((message) => message.type === "comment").length,
    dm: platformMessages.filter((message) => message.type === "dm").length,
  }), [platformMessages]);
  const readCounts = useMemo(() => ({
    all: platformMessages.length,
    unread: platformMessages.filter((message) => !message.isRead).length,
  }), [platformMessages]);
  const statusCounts = useMemo(() => ({
    inbox: platformMessages.filter((message) => !message.isDone).length,
    starred: platformMessages.filter((message) => message.isStarred).length,
    done: platformMessages.filter((message) => message.isDone).length,
  }), [platformMessages]);
  const unreadCount = useMemo(
    () => allMessages.filter((message) => !message.isRead).length,
    [allMessages],
  );
  const todayCount = useMemo(() => {
    const now = new Date(currentTime);
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    return allMessages.filter((message) => (Date.parse(message.time) || 0) >= todayStart).length;
  }, [allMessages, currentTime]);
  const repliedCount = useMemo(
    () => allMessages.filter((message) => message.isReplied).length,
    [allMessages],
  );

  useEffect(() => {
    document.title = unreadCount > 0 ? `(${unreadCount}) social-inbox` : "social-inbox";
  }, [unreadCount]);

  useEffect(() => {
    function handleShortcut(event: KeyboardEvent) {
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
      ) return;
      if (event.key === "/") {
        event.preventDefault();
        searchInputRef.current?.focus();
        return;
      }
      if (filtered.length === 0) return;
      const currentIndex = filtered.findIndex(
        (message) => `${message.platform}-${message.id}` === selectedMessageKey,
      );
      if (event.key === "j" || event.key === "k") {
        event.preventDefault();
        const nextIndex = event.key === "j"
          ? Math.min(currentIndex < 0 ? 0 : currentIndex + 1, filtered.length - 1)
          : Math.max(currentIndex < 0 ? filtered.length - 1 : currentIndex - 1, 0);
        const message = filtered[nextIndex];
        const key = `${message.platform}-${message.id}`;
        setSelectedMessageKey(key);
        messageElements.current.get(key)?.scrollIntoView({ block: "nearest" });
        return;
      }
      if (currentIndex < 0) return;
      const message = filtered[currentIndex];
      const key = `${message.platform}-${message.id}`;
      if (event.key === "r") {
        setReplyOpen((current) => ({ ...current, [key]: true }));
      } else if (event.key === "e") {
        void updateMessageState(message, message.isDone ? "undone" : "done");
      }
    }
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [filtered, selectedMessageKey]);

  if (status === "loading") {
    return <main className="grid min-h-screen place-items-center text-sm text-slate-500">Loading...</main>;
  }

  if (!session) {
    return (
      <main className="grid min-h-screen place-items-center bg-slate-50 px-4">
        <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h1 className="text-2xl font-bold text-slate-950">social-inbox</h1>
          <p className="mt-2 text-sm text-slate-600">Sign in to view your unified inbox.</p>
          <Link href="/connections" className="mt-5 inline-flex rounded-lg bg-slate-950 px-4 py-2.5 text-sm font-semibold text-white">
            Manage connections
          </Link>
          <nav className="mt-6 flex gap-4 text-sm text-slate-500">
            <Link href="/privacy" className="hover:text-slate-900">Privacy Policy</Link>
            <Link href="/terms" className="hover:text-slate-900">Terms of Service</Link>
          </nav>
        </section>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-4">
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-slate-950">social-inbox</h1>
            <p className="truncate text-xs text-slate-500">{session.user?.email}</p>
          </div>
          <nav className="flex shrink-0 items-center gap-2">
            <ThemeToggle />
            <Link href="/connections" className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700">
              Manage connections
            </Link>
          </nav>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-4 py-6">
        {data?.errors.map((error, index) => (
          <div
            key={`${error.platform}-${error.kind || "error"}-${index}`}
            role="alert"
            className={`mb-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 text-amber-800 ${
              error.kind === "notice" ? "px-2 py-1 text-xs" : "px-3 py-2 text-sm"
            }`}
          >
            {error.kind !== "notice" && <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />}
            <span>
              <strong className={error.kind === "notice" ? "" : "capitalize"}>
                {error.kind === "notice" ? "Notice" : error.platform}:
              </strong>{" "}
              {error.message}
              {error.reconnect && (
                <Link
                  href="/api/connect/google"
                  className="ml-2 inline-flex font-semibold underline underline-offset-2"
                >
                  Reconnect YouTube
                </Link>
              )}
            </span>
          </div>
        ))}
        {(data?.stateError || stateActionError) && (
          <div role="alert" className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            {stateActionError || data?.stateError}
          </div>
        )}

        <div className="mb-3 flex items-center justify-between md:hidden">
          <button
            type="button"
            onClick={() => setSidebarOpen((open) => !open)}
            aria-expanded={sidebarOpen}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700"
          >
            {sidebarOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            Filters
          </button>
          <button onClick={loadInbox} className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600" aria-label="Refresh inbox">
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
          {lastUpdated && (
            <span className="text-[11px] text-slate-400">
              Updated {new Date(lastUpdated).toLocaleTimeString()}
            </span>
          )}
        </div>

        <div className="grid gap-5 md:grid-cols-[210px_minmax(0,1fr)]">
          <aside className={`${sidebarOpen ? "block" : "hidden"} rounded-xl border border-slate-200 bg-white p-3 md:block md:self-start`}>
            <FilterGroup
              title="Status"
              filters={statusFilters}
              selected={statusFilter}
              counts={statusCounts}
              onSelect={(value) => {
                setStatusFilter(value as StatusFilter);
                setSidebarOpen(false);
              }}
            />
            <div className="my-4 border-t border-slate-100" />
            <FilterGroup
              title="Platform"
              filters={platformFilters}
              selected={platformFilter}
              counts={platformCounts}
              onSelect={(value) => {
                setPlatformFilter(value as PlatformFilter);
                setSidebarOpen(false);
              }}
            />
            <div className="my-4 border-t border-slate-100" />
            <FilterGroup
              title="Type"
              filters={typeFilters}
              selected={typeFilter}
              counts={typeCounts}
              onSelect={(value) => {
                setTypeFilter(value as TypeFilter);
                setSidebarOpen(false);
              }}
            />
            <div className="my-4 border-t border-slate-100" />
            <FilterGroup
              title="Read status"
              filters={readFilters}
              selected={readFilter}
              counts={readCounts}
              onSelect={(value) => {
                setReadFilter(value as ReadFilter);
                setSidebarOpen(false);
              }}
            />
          </aside>

          <section className="min-w-0">
            <div className="mb-3 grid grid-cols-3 gap-2">
              <Stat label="Today" value={todayCount} />
              <Stat label="Unread" value={unreadCount} />
              <Stat label="Replied" value={repliedCount} />
            </div>
            <label className="relative mb-3 block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Search by name or message..."
                aria-label="Search inbox by name or message"
                className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-slate-400"
              />
            </label>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => void markAllAsRead()}
                className="mb-3 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Mark all as read ({unreadCount})
              </button>
            )}
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-500">
                Date
                <select
                  aria-label="Filter by date"
                  value={dateFilter}
                  onChange={(event) => setDateFilter(event.target.value as DateFilter)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-700"
                >
                  {dateFilters.map((filter) => (
                    <option key={filter.value} value={filter.value}>{filter.label}</option>
                  ))}
                </select>
              </label>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-500">
                Sort
                <select
                  aria-label="Sort order"
                  value={sortOrder}
                  onChange={(event) => setSortOrder(event.target.value as SortOrder)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-700"
                >
                  <option value="newest">Newest first</option>
                  <option value="oldest">Oldest first</option>
                </select>
              </label>
            </div>
            <div className="mb-4 hidden items-center justify-between md:flex">
              <h2 className="text-lg font-semibold text-slate-900">Inbox <span className="ml-1 text-sm font-normal text-slate-500">{filtered.length}</span></h2>
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-400">
                  {loading ? "Updating..." : lastUpdated ? `Updated ${new Date(lastUpdated).toLocaleTimeString()}` : ""}
                </span>
                <button onClick={loadInbox} className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600" aria-label="Refresh inbox">
                  <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
                </button>
              </div>
            </div>
            <div className="space-y-2">
              {loading && allMessages.length === 0 && (
                <div className="space-y-3" aria-label="Loading inbox">
                  {[1, 2, 3].map((item) => (
                    <div key={item} className="animate-pulse rounded-xl border border-slate-200 bg-white p-3">
                      <div className="flex gap-3">
                        <div className="h-10 w-10 rounded-full bg-slate-100" />
                        <div className="flex-1 space-y-3 pt-1">
                          <div className="h-4 w-1/3 rounded bg-slate-100" />
                          <div className="h-4 w-4/5 rounded bg-slate-100" />
                          <div className="h-10 rounded bg-slate-100" />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {filtered.map((message) => (
                <article
                  key={`${message.platform}-${message.id}`}
                  ref={(element) => {
                    const key = `${message.platform}-${message.id}`;
                    if (element) messageElements.current.set(key, element);
                    else messageElements.current.delete(key);
                  }}
                  onClick={() => void markAsRead(message)}
                  className={`rounded-xl border bg-white p-2.5 shadow-sm ${selectedMessageKey === `${message.platform}-${message.id}` ? "ring-2 ring-blue-400" : ""} ${message.isRead ? "border-slate-200" : "border-slate-300"}`}
                >
                  <div className="flex gap-2.5">
                    {!message.isRead && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-blue-600" aria-label="Unread" />}
                    {message.senderPhoto ? (
                      <img src={message.senderPhoto} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover" />
                    ) : (
                      <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-slate-100">
                        <PlatformIcon platform={message.platform} />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                            <p className="truncate font-semibold text-slate-900">{message.senderName}</p>
                            <PlatformIcon platform={message.platform} />
                          <span className="flex items-center gap-1 text-[11px] text-slate-500 capitalize">
                            {message.type === "dm" ? <Send className="h-3 w-3" /> : <MessageCircle className="h-3 w-3" />}
                            {message.type}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <time className="text-[11px] text-slate-400">{message.time ? new Date(message.time).toLocaleString() : ""}</time>
                          <button
                            type="button"
                            aria-label={message.isStarred ? "Remove star" : "Star"}
                            title={message.isStarred ? "Remove star" : "Star"}
                            onClick={(event) => {
                              event.stopPropagation();
                              void updateMessageState(message, message.isStarred ? "unstar" : "star");
                            }}
                            className={`rounded p-1 ${message.isStarred ? "text-amber-500" : "text-slate-400 hover:text-amber-500"}`}
                          >
                            <Star className="h-4 w-4" fill={message.isStarred ? "currentColor" : "none"} />
                          </button>
                          <button
                            type="button"
                            aria-label={message.isDone ? "Move to inbox" : "Mark done"}
                            title={message.isDone ? "Move to inbox" : "Mark done"}
                            onClick={(event) => {
                              event.stopPropagation();
                              void updateMessageState(message, message.isDone ? "undone" : "done");
                            }}
                            className="rounded p-1 text-slate-400 hover:text-slate-700"
                          >
                            <Archive className="h-4 w-4" />
                          </button>
                          {message.type === "comment" && <div className="relative">
                            <button
                              type="button"
                              aria-label="More comment actions"
                              aria-expanded={Boolean(openActions[`${message.platform}-${message.id}`])}
                              onClick={(event) => {
                                event.stopPropagation();
                                const key = `${message.platform}-${message.id}`;
                                setOpenActions((current) => ({ ...current, [key]: !current[key] }));
                              }}
                              className="rounded p-1 text-slate-400 hover:text-slate-700"
                            >
                              <MoreHorizontal className="h-4 w-4" />
                            </button>
                            {openActions[`${message.platform}-${message.id}`] && (
                              <div
                                role="menu"
                                onClick={(event) => event.stopPropagation()}
                                className="absolute right-0 z-10 mt-1 w-48 rounded-lg border border-slate-200 bg-white p-1 shadow-lg"
                              >
                                <a
                                  role="menuitem"
                                  href={message.link}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="flex items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs text-slate-700 hover:bg-slate-100"
                                >
                                  <ExternalLink className="h-3.5 w-3.5" /> Open original post
                                </a>
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={async () => {
                                    try {
                                      await navigator.clipboard.writeText(message.text);
                                      setReplyStatus((current) => ({ ...current, [`${message.platform}-${message.id}`]: "Text copied." }));
                                    } catch {
                                      setStateActionError("Could not copy text. Check browser clipboard permissions.");
                                    }
                                    setOpenActions((current) => ({ ...current, [`${message.platform}-${message.id}`]: false }));
                                  }}
                                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs text-slate-700 hover:bg-slate-100"
                                >
                                  <Copy className="h-3.5 w-3.5" /> Copy text
                                </button>
                                {message.platform === "facebook" && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => void performMessageAction(message, "like")}
                                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs text-slate-700 hover:bg-slate-100"
                                  >
                                    <Heart className="h-3.5 w-3.5" /> Like comment
                                  </button>
                                )}
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => void performMessageAction(message, "hide")}
                                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs text-slate-700 hover:bg-slate-100"
                                >
                                  <EyeOff className="h-3.5 w-3.5" /> Hide comment
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => void performMessageAction(message, "delete")}
                                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs text-rose-700 hover:bg-rose-50"
                                >
                                  <Trash2 className="h-3.5 w-3.5" /> Delete comment
                                </button>
                              </div>
                            )}
                          </div>}
                        </div>
                      </div>
                      <p className={`mt-1 whitespace-pre-wrap break-words text-sm leading-5 text-slate-700 ${expandedText[`${message.platform}-${message.id}`] ? "" : "line-clamp-2"}`}>{message.text}</p>
                      {message.text.length > 120 && (
                        <button
                          type="button"
                          className="mt-0.5 text-xs font-semibold text-slate-500 hover:text-slate-900"
                          onClick={() => {
                            const key = `${message.platform}-${message.id}`;
                            setExpandedText((current) => ({ ...current, [key]: !current[key] }));
                          }}
                        >
                          {expandedText[`${message.platform}-${message.id}`] ? "less" : "more"}
                        </button>
                      )}
                      {(message.replies?.length ?? 0) > 0 && (
                        <div className="mt-1">
                          <button
                            type="button"
                            aria-expanded={Boolean(openReplies[`${message.platform}-${message.id}`])}
                            onClick={() => {
                              const key = `${message.platform}-${message.id}`;
                              setOpenReplies((current) => ({ ...current, [key]: !current[key] }));
                            }}
                            className="inline-flex items-center gap-1 text-sm font-semibold text-slate-600 hover:text-slate-950"
                          >
                            <ChevronDown className={`h-4 w-4 transition-transform ${openReplies[`${message.platform}-${message.id}`] ? "rotate-180" : ""}`} />
                            View {message.replies?.length} {message.replies?.length === 1 ? "reply" : "replies"}
                          </button>
                          {openReplies[`${message.platform}-${message.id}`] && (
                            <div className="mt-2 space-y-2 border-l-2 border-slate-100 pl-3">
                              {message.replies?.map((reply) => (
                                <div key={reply.id} className="flex gap-2.5">
                                  {reply.senderPhoto ? (
                                    <img src={reply.senderPhoto} alt="" className="h-7 w-7 shrink-0 rounded-full object-cover" />
                                  ) : (
                                    <div className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-slate-100 text-[10px] font-semibold text-slate-600">
                                      {reply.senderName.slice(0, 1).toUpperCase()}
                                    </div>
                                  )}
                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="text-sm font-semibold text-slate-800">{reply.senderName}</span>
                                      {reply.isMe && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">You</span>}
                                    </div>
                                    <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-700">{reply.text}</p>
                                    <time className="mt-1 block text-xs text-slate-400">{reply.time ? new Date(reply.time).toLocaleString() : ""}</time>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                      <div className="mt-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            const key = `${message.platform}-${message.id}`;
                            setReplyOpen((current) => ({ ...current, [key]: !current[key] }));
                          }}
                          className="text-xs font-semibold text-slate-600 hover:text-slate-950"
                        >
                          {replyOpen[`${message.platform}-${message.id}`] ? "Close reply" : "Reply"}
                        </button>
                      </div>
                      {replyOpen[`${message.platform}-${message.id}`] && (
                        <div className="mt-2 space-y-2">
                          {savedReplies.length > 0 && (
                            <select
                              aria-label="Choose a saved reply"
                              defaultValue=""
                              onChange={(event) => {
                                const template = savedReplies.find((item) => item.id === event.target.value);
                                if (!template) return;
                                const key = `${message.platform}-${message.id}`;
                                setReplyText((current) => ({ ...current, [key]: template.text }));
                                event.target.value = "";
                              }}
                              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
                            >
                              <option value="">Insert saved reply...</option>
                              {savedReplies.map((reply) => (
                                <option key={reply.id} value={reply.id}>{reply.text}</option>
                              ))}
                            </select>
                          )}
                          <form
                            className="flex flex-wrap gap-2"
                            onSubmit={(event) => {
                              event.preventDefault();
                              void sendReply(message);
                            }}
                          >
                            <input
                              autoFocus
                              value={replyText[`${message.platform}-${message.id}`] ?? ""}
                              onChange={(event) => {
                                const key = `${message.platform}-${message.id}`;
                                setReplyText((current) => ({ ...current, [key]: event.target.value }));
                                setReplyStatus((current) => ({ ...current, [key]: "" }));
                              }}
                              placeholder={`Reply on ${message.platform}...`}
                              className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-slate-400"
                            />
                            <button
                              type="submit"
                              disabled={replying[`${message.platform}-${message.id}`] || !replyText[`${message.platform}-${message.id}`]?.trim()}
                              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-slate-950 px-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              <Send className="h-4 w-4" />
                              Send
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const key = `${message.platform}-${message.id}`;
                                setReplyOpen((current) => ({ ...current, [key]: false }));
                                setReplyText((current) => ({ ...current, [key]: "" }));
                              }}
                              className="h-9 rounded-lg border border-slate-200 px-3 text-sm font-medium text-slate-600"
                            >
                              Cancel
                            </button>
                          </form>
                          <form
                            className="flex gap-2"
                            onSubmit={(event) => {
                              event.preventDefault();
                              void saveReplyTemplate();
                            }}
                          >
                            <input
                              value={newSavedReply}
                              maxLength={500}
                              onChange={(event) => setNewSavedReply(event.target.value)}
                              placeholder="Save this text as a template..."
                              className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none placeholder:text-slate-400 focus:border-slate-400"
                            />
                            <button type="submit" disabled={!newSavedReply.trim()} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 disabled:opacity-40">Save reply</button>
                          </form>
                          {(savedReplyError || data?.stateError) && (
                            <p role="alert" className="text-xs text-rose-700">{savedReplyError || data?.stateError}</p>
                          )}
                        </div>
                      )}
                              {replyStatus[`${message.platform}-${message.id}`] && (
                                <p className={`mt-2 text-xs ${["Reply sent.", "Text copied.", "Comment liked."].includes(replyStatus[`${message.platform}-${message.id}`]) ? "text-emerald-700" : "text-rose-700"}`}>
                          {replyStatus[`${message.platform}-${message.id}`]}
                        </p>
                      )}
                    </div>
                  </div>
                </article>
              ))}

              {!loading && filtered.length === 0 && (
                <div className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-12 text-center">
                  <MessageCircle className="mx-auto h-8 w-8 text-slate-400" />
                  <p className="mt-3 text-sm font-semibold text-slate-700">No messages here yet</p>
                  <p className="mt-1 text-sm text-slate-500">Try another filter or refresh your inbox.</p>
                </div>
              )}
            </div>
            <p className="mt-4 text-center text-[11px] text-slate-400">
              Shortcuts: / search · j/k navigate · r reply · e mark done
            </p>
          </section>
        </div>
      </div>
      <footer className="mx-auto flex w-full max-w-6xl gap-4 px-4 pb-6 text-xs text-slate-500">
        <Link href="/privacy" className="hover:text-slate-900">Privacy Policy</Link>
        <Link href="/terms" className="hover:text-slate-900">Terms of Service</Link>
      </footer>
    </main>
  );
}

function FilterGroup<T extends string>({
  title,
  filters,
  selected,
  counts,
  onSelect,
}: {
  title: string;
  filters: T[];
  selected: T;
  counts: Record<T, number>;
  onSelect: (filter: T) => void;
}) {
  return (
    <section>
      <h2 className="mb-2 px-2 text-xs font-bold uppercase tracking-wide text-slate-400">{title}</h2>
      <div className="space-y-1">
        {filters.map((filter) => (
          <button
            key={filter}
            type="button"
            onClick={() => onSelect(filter)}
            className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm font-medium ${selected === filter ? "bg-slate-950 text-white" : "text-slate-600 hover:bg-slate-100"}`}
          >
            <span className="capitalize">{filter === "all" ? (title === "Type" ? "All types" : "All") : filter === "dm" ? "DMs" : filter === "comment" ? "Comments" : filter}</span>
            <span className={`rounded-full px-2 py-0.5 text-xs ${selected === filter ? "bg-white/15" : "bg-slate-100 text-slate-500"}`}>{counts[filter]}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
      <p className="text-[11px] font-medium text-slate-500">{label}</p>
      <p className="text-lg font-semibold text-slate-900">{value}</p>
    </div>
  );
}
