"use client";

import Link from "next/link";
import { signOut, useSession } from "next-auth/react";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ChevronDown,
  ExternalLink,
  Menu,
  MessageCircle,
  RefreshCw,
  Send,
  X,
} from "lucide-react";
import type { InboxMessage, InboxReply, PlatformName } from "@/lib/platforms/types";
import ThemeToggle from "@/components/theme-toggle";

type InboxResponse = {
  messages: InboxMessage[];
  connected: PlatformName[];
  errors: Array<{ platform: PlatformName; message: string }>;
};

type PlatformFilter = "all" | PlatformName;
type TypeFilter = "all" | "comment" | "dm";

const platformFilters: PlatformFilter[] = ["all", "youtube", "facebook", "instagram"];
const typeFilters: TypeFilter[] = ["all", "comment", "dm"];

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
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [replyText, setReplyText] = useState<Record<string, string>>({});
  const [replying, setReplying] = useState<Record<string, boolean>>({});
  const [replyStatus, setReplyStatus] = useState<Record<string, string>>({});
  const [openReplies, setOpenReplies] = useState<Record<string, boolean>>({});

  const loadInbox = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/inbox", { cache: "no-store" });
      if (!response.ok) {
        setData({ messages: [], connected: [], errors: [{ platform: "youtube", message: "Please sign in again." }] });
        return;
      }
      setData(await response.json());
    } catch {
      setData({
        messages: [],
        connected: [],
        errors: [{ platform: "youtube", message: "The inbox could not be reached." }],
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (status === "authenticated") void loadInbox();
  }, [status, loadInbox]);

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

  const allMessages = useMemo(() => data?.messages ?? [], [data?.messages]);
  const platformMessages = useMemo(
    () => allMessages.filter((message) => platformFilter === "all" || message.platform === platformFilter),
    [allMessages, platformFilter],
  );
  const filtered = useMemo(
    () => platformMessages.filter((message) => typeFilter === "all" || message.type === typeFilter),
    [platformMessages, typeFilter],
  );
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
            <button onClick={() => signOut({ callbackUrl: "/" })} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-600">
              Sign out
            </button>
          </nav>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-4 py-6">
        {data?.errors.map((error) => (
          <div key={error.platform} className="mb-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span><strong className="capitalize">{error.platform}:</strong> {error.message}</span>
          </div>
        ))}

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
        </div>

        <div className="grid gap-5 md:grid-cols-[210px_minmax(0,1fr)]">
          <aside className={`${sidebarOpen ? "block" : "hidden"} rounded-xl border border-slate-200 bg-white p-3 md:block md:self-start`}>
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
          </aside>

          <section className="min-w-0">
            <div className="mb-4 hidden items-center justify-between md:flex">
              <h2 className="text-lg font-semibold text-slate-900">Inbox <span className="ml-1 text-sm font-normal text-slate-500">{filtered.length}</span></h2>
              <button onClick={loadInbox} className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600" aria-label="Refresh inbox">
                <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
              </button>
            </div>
            <div className="space-y-3">
              {loading && allMessages.length === 0 && (
                <div className="space-y-3" aria-label="Loading inbox">
                  {[1, 2, 3].map((item) => (
                    <div key={item} className="animate-pulse rounded-xl border border-slate-200 bg-white p-4">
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
                <article key={`${message.platform}-${message.id}`} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex gap-3">
                    {message.senderPhoto ? (
                      <img src={message.senderPhoto} alt="" className="h-10 w-10 shrink-0 rounded-full object-cover" />
                    ) : (
                      <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-slate-100">
                        <PlatformIcon platform={message.platform} />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="truncate font-semibold text-slate-900">{message.senderName}</p>
                            <PlatformIcon platform={message.platform} />
                          </div>
                          <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-500 capitalize">
                            {message.type === "dm" ? <Send className="h-3 w-3" /> : <MessageCircle className="h-3 w-3" />}
                            {message.type}
                          </p>
                        </div>
                        <a href={message.link} target="_blank" rel="noreferrer" className="shrink-0 text-slate-400 hover:text-slate-700" aria-label="Open original">
                          <ExternalLink className="h-4 w-4" />
                        </a>
                      </div>
                      <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-slate-700">{message.text}</p>
                      <time className="mt-2 block text-xs text-slate-400">{message.time ? new Date(message.time).toLocaleString() : ""}</time>
                      {(message.replies?.length ?? 0) > 0 && (
                        <div className="mt-3">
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
                            <div className="mt-3 space-y-3 border-l-2 border-slate-100 pl-4">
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
                      <form
                        className="mt-3 flex gap-2"
                        onSubmit={(event) => {
                          event.preventDefault();
                          void sendReply(message);
                        }}
                      >
                        <input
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
                          className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-slate-950 px-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <Send className="h-4 w-4" />
                          <span className="hidden sm:inline">Send</span>
                        </button>
                      </form>
                      {replyStatus[`${message.platform}-${message.id}`] && (
                        <p className={`mt-2 text-xs ${replyStatus[`${message.platform}-${message.id}`] === "Reply sent." ? "text-emerald-700" : "text-rose-700"}`}>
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
          </section>
        </div>
      </div>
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
