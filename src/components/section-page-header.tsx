"use client";

import { useRouter } from "next/navigation";
import { ArrowLeft, RefreshCw } from "lucide-react";

type SectionPageHeaderProps = {
  title: string;
  lastUpdated?: number | null;
  onRefresh?: () => void;
  refreshing?: boolean;
};

export default function SectionPageHeader({
  title,
  lastUpdated,
  onRefresh,
  refreshing = false,
}: SectionPageHeaderProps) {
  const router = useRouter();

  function goBack() {
    if (window.history.length > 1) router.back();
    else router.push("/");
  }

  return (
    <header className="mb-2 border-b border-[var(--border)] bg-[var(--surface)]">
      <div className="mx-auto flex h-10 max-w-5xl items-center gap-2 px-3 sm:px-5">
        <button
          type="button"
          onClick={goBack}
          aria-label="Go back"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--foreground)]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        </button>
        <h1 className="truncate text-base font-bold text-[var(--foreground)]">{title}</h1>
        {onRefresh && (
          <>
            <span className="ml-auto truncate text-[11px] text-[var(--muted)]">
              Last updated {lastUpdated ? new Date(lastUpdated).toLocaleTimeString() : "—"}
            </span>
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              aria-label="Refresh"
              title="Refresh"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--foreground)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} aria-hidden="true" />
            </button>
          </>
        )}
      </div>
    </header>
  );
}
