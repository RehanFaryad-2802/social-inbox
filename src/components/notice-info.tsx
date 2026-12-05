"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { Info, X } from "lucide-react";
import { getNoticeById, type NoticeId } from "@/lib/notices";

export default function NoticeInfo({
  noticeId,
  message,
  align = "start",
  className = "",
}: {
  noticeId: NoticeId;
  message?: string;
  align?: "start" | "end";
  className?: string;
}) {
  const notice = getNoticeById(noticeId);
  const tooltipId = useId();
  const containerRef = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !containerRef.current?.contains(event.target)) {
        setOpen(false);
      }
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

  return (
    <span ref={containerRef} className={`relative inline-flex align-middle ${className}`}>
      <button
        type="button"
        aria-label={`More information: ${notice.title}`}
        aria-controls={tooltipId}
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
      >
        <Info className="h-4 w-4" aria-hidden="true" />
      </button>
      {open && (
        <span
          id={tooltipId}
          role="dialog"
          aria-label={notice.title}
          className={`absolute top-full z-[80] mt-2 w-[min(18rem,85vw)] rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-left text-[var(--foreground)] shadow-xl ${
            align === "end" ? "right-0" : "left-0"
          }`}
        >
          <span className="flex items-start justify-between gap-2">
            <span className="text-xs font-semibold">{notice.title}</span>
            <button
              type="button"
              aria-label="Close notice"
              onClick={() => setOpen(false)}
              className="rounded p-0.5 text-[var(--muted)] hover:bg-[var(--surface-muted)]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </span>
          <span className="mt-1 block text-xs leading-5 text-[var(--muted)]">
            {message ?? notice.message}
          </span>
          <Link
            href="/notices"
            onClick={() => setOpen(false)}
            className="mt-2 inline-flex text-xs font-semibold text-emerald-700 underline underline-offset-2 dark:text-emerald-300"
          >
            See all notices
          </Link>
        </span>
      )}
    </span>
  );
}
