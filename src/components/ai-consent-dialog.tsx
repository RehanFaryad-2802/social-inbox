"use client";

import { useEffect, useRef } from "react";
import { useScrollLock } from "@/lib/use-scroll-lock";
import { getAiConsentText } from "@/lib/ai-consent";

export default function AiConsentDialog({
  open,
  providerName,
  saving,
  error,
  onAllow,
  onCancel,
}: {
  open: boolean;
  providerName: string;
  saving: boolean;
  error: string;
  onAllow: () => void;
  onCancel: () => void;
}) {
  const allowButton = useRef<HTMLButtonElement>(null);
  useScrollLock(open);

  useEffect(() => {
    if (!open) return;
    allowButton.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving) onCancel();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onCancel, open, saving]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[100] grid place-items-center overflow-y-auto bg-slate-950/60 p-4">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="ai-consent-title"
        aria-describedby="ai-consent-description"
        className="w-full max-w-lg rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 text-[var(--foreground)] shadow-2xl sm:p-6"
      >
        <h2 id="ai-consent-title" className="text-lg font-bold">
          Allow AI reply suggestions?
        </h2>
        <p id="ai-consent-description" className="mt-3 text-sm leading-6 text-[var(--muted)]">
          {getAiConsentText(providerName)}
        </p>
        {error && (
          <p role="alert" className="mt-3 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-[var(--foreground)]">
            {error}
          </p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            className="rounded-lg border border-[var(--border)] px-4 py-2 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-500 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            ref={allowButton}
            type="button"
            onClick={onAllow}
            disabled={saving}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-500 disabled:opacity-50"
          >
            {saving ? "Saving..." : "Allow"}
          </button>
        </div>
      </section>
    </div>
  );
}
