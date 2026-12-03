"use client";

import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";

export default function SectionPageHeader({ title }: { title: string }) {
  const router = useRouter();

  function goBack() {
    if (window.history.length > 1) router.back();
    else router.push("/");
  }

  return (
    <header className="mb-4 border-b border-[var(--border)] bg-[var(--surface)]">
      <div className="mx-auto flex h-12 max-w-5xl items-center gap-3 px-3 sm:px-5">
        <button
          type="button"
          onClick={goBack}
          aria-label="Go back"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--foreground)]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        </button>
        <h1 className="truncate text-base font-bold text-[var(--foreground)]">{title}</h1>
      </div>
    </header>
  );
}
