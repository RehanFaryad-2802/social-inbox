"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { LoaderCircle, Sparkles } from "lucide-react";
import AiConsentDialog from "@/components/ai-consent-dialog";
import { useAiSuggestionsSettings } from "@/components/ai-suggestions-provider";
import type { AiConversationMessage, AiKind } from "@/lib/ai-replies";
import type { PlatformName } from "@/lib/platforms/types";

type SuggestionError = {
  message: string;
  details: string;
};

function boundedRequestMessages(
  messages: AiConversationMessage[],
  context: {
    platform: PlatformName;
    kind: AiKind;
    threadId: string;
    lastMessageId: string;
    bypassCache: boolean;
  },
) {
  const selected = messages.slice(-10).map((message) => ({
    role: message.role,
    text: message.text.slice(0, 1000),
    time: message.time.slice(0, 100),
  }));
  const budgetBytes = 18 * 1024;
  while (
    selected.length > 1 &&
    new TextEncoder().encode(JSON.stringify({ ...context, messages: selected })).byteLength > budgetBytes
  ) {
    selected.shift();
  }
  return selected;
}

export default function AiReplySuggestions({
  platform,
  kind,
  threadId,
  lastMessageId,
  messages,
  value,
  blocked = false,
  className = "relative min-w-0 flex-1",
  onApply,
  children,
}: {
  platform: PlatformName;
  kind: AiKind;
  threadId: string;
  lastMessageId: string;
  messages: AiConversationMessage[];
  value: string;
  blocked?: boolean;
  className?: string;
  onApply: (text: string) => void;
  children: ReactNode;
}) {
  const {
    enabled,
    consentAccepted,
    loading: settingsLoading,
    saving: settingsSaving,
    storageAvailable,
    providerName,
    savePreferences,
  } = useAiSuggestionsSettings();
  const errorDetailsId = useId();
  const composerRef = useRef<HTMLDivElement>(null);
  const valueRef = useRef(value);
  const afterConsentRef = useRef(false);
  const draftKey = JSON.stringify([threadId, lastMessageId]);
  const generatedFor = useRef<{ key: string; generated: boolean }>({
    key: draftKey,
    generated: false,
  });
  const [consentOpen, setConsentOpen] = useState(false);
  const [draftStatus, setDraftStatus] = useState<{
    key: string;
    previousText: string;
    applied: boolean;
    needsHuman: boolean;
  }>({ key: draftKey, previousText: "", applied: false, needsHuman: false });
  const activeDraft = draftStatus.key === draftKey
    ? draftStatus
    : { key: draftKey, previousText: "", applied: false, needsHuman: false };
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<SuggestionError | null>(null);
  const [showDetails, setShowDetails] = useState(false);
  const [consentError, setConsentError] = useState("");

  useEffect(() => {
    valueRef.current = value;
  }, [value]);

  useLayoutEffect(() => {
    const resizeTextarea = () => {
      const textarea = composerRef.current?.querySelector("textarea");
      if (!textarea) return;

      textarea.style.height = "auto";
      const maxHeight = Number.parseFloat(window.getComputedStyle(textarea).maxHeight);
      const height = Number.isFinite(maxHeight)
        ? Math.min(textarea.scrollHeight, maxHeight)
        : textarea.scrollHeight;
      textarea.style.height = `${height}px`;
      textarea.style.overflowY = textarea.scrollHeight > height ? "auto" : "hidden";
    };

    resizeTextarea();
    window.addEventListener("resize", resizeTextarea);
    return () => window.removeEventListener("resize", resizeTextarea);
  }, [value]);

  async function generate(bypassCache: boolean) {
    setLoading(true);
    setError(null);
    setShowDetails(false);
    try {
      const requestContext = { platform, kind, threadId, lastMessageId, bypassCache };
      const response = await fetch("/api/ai/suggest-replies", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...requestContext,
          messages: boundedRequestMessages(messages, requestContext),
        }),
      });
      const result = await response.json() as {
        reply?: string;
        needsHuman?: boolean;
        message?: string;
        error?: SuggestionError;
      };
      if (!response.ok) {
        setError({
          message: result.error?.message || "A reply draft could not be created. Please try again.",
          details: result.error?.details || "The suggestion request failed.",
        });
      } else if (!result.reply) {
        setError({
          message: result.message || "No suggestion for this message. Write your own reply.",
          details: "The provider returned no reply text.",
        });
      } else {
        setDraftStatus({
          key: draftKey,
          previousText: valueRef.current,
          applied: true,
          needsHuman: result.needsHuman === true,
        });
        onApply(result.reply);
        generatedFor.current = { key: draftKey, generated: true };
      }
    } catch (cause) {
      setError({
        message: "A reply draft could not be created. Please try again.",
        details: cause instanceof Error ? cause.message : "The request could not reach the server.",
      });
    } finally {
      setLoading(false);
    }
  }

  async function onSuggestClick() {
    if (blocked || settingsLoading || loading || settingsSaving) return;
    setConsentError("");
    setError(null);
    if (!storageAvailable) {
      setError({
        message: "AI suggestions are unavailable until account settings storage is configured.",
        details: "Apply supabase/migrations/2026120602_ai_reply_suggestions.sql, supabase/migrations/2026120802_ai_daily_limit.sql, and supabase/ai_style.sql, then try again.",
      });
      return;
    }
    if (!consentAccepted || !enabled) {
      afterConsentRef.current = true;
      setConsentOpen(true);
      return;
    }
    await generate(
      generatedFor.current.key === draftKey && generatedFor.current.generated,
    );
  }

  async function allowConsent() {
    setConsentError("");
    try {
      const result = await savePreferences(true, true);
      if (!result.storageAvailable) {
        setConsentOpen(false);
        afterConsentRef.current = false;
        setError({
          message: "AI suggestions are unavailable until account settings storage is configured.",
          details: "Apply supabase/migrations/2026120602_ai_reply_suggestions.sql and supabase/ai_style.sql, then try again.",
        });
        return;
      }
      setConsentOpen(false);
      const shouldGenerate = afterConsentRef.current;
      afterConsentRef.current = false;
      if (shouldGenerate) {
        await generate(
          generatedFor.current.key === draftKey && generatedFor.current.generated,
        );
      }
    } catch {
      setConsentError("Could not save your AI consent. Please try again.");
    }
  }

  function undoDraft() {
    onApply(activeDraft.previousText);
    setDraftStatus({
      key: draftKey,
      previousText: activeDraft.previousText,
      applied: false,
      needsHuman: false,
    });
    setError(null);
  }

  return (
    <div className={className}>
      <div
        ref={composerRef}
        className="flex min-w-0 items-start gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 focus-within:border-emerald-600 focus-within:outline focus-within:outline-2 focus-within:outline-emerald-600/60"
      >
        <button
          type="button"
          onClick={() => void onSuggestClick()}
          disabled={blocked || settingsLoading || loading || settingsSaving}
          aria-label="Suggest a reply"
          title="Suggest a reply"
          className="mt-0 inline-flex h-8 w-8 flex-[0_0_32px] items-center justify-center rounded-md text-emerald-700 hover:bg-emerald-600/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-emerald-500 dark:text-emerald-300 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {loading
            ? <LoaderCircle className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            : <Sparkles className="h-4 w-4" aria-hidden="true" />}
        </button>
        {children}
      </div>
      {activeDraft.applied && value && (
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 pl-[51px] text-xs text-[var(--muted)]" role="status">
          <span>AI draft. Check before sending.</span>
          {activeDraft.previousText && (
            <button
              type="button"
              onClick={undoDraft}
              className="font-semibold underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-500"
            >
              Undo
            </button>
          )}
        </div>
      )}
      {activeDraft.needsHuman && value && (
        <p role="note" className="mt-1.5 ml-[51px] rounded-lg border border-amber-500/40 bg-amber-500/10 px-2 py-1.5 text-xs text-[var(--foreground)]">
          This message may need your personal attention.
        </p>
      )}
      {error && (
        <div role="alert" className="mt-1.5 pl-[51px] text-xs text-rose-700 dark:text-rose-300">
          <p>{error.message}</p>
          <button
            type="button"
            aria-expanded={showDetails}
            aria-controls={errorDetailsId}
            onClick={() => setShowDetails((current) => !current)}
            className="mt-1 font-semibold underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-rose-500"
          >
            {showDetails ? "Hide details" : "Details"}
          </button>
          <p id={errorDetailsId} hidden={!showDetails} className="mt-1 break-words">
            {error.details}
          </p>
        </div>
      )}
      <AiConsentDialog
        open={consentOpen}
        providerName={providerName}
        saving={settingsSaving}
        error={consentError}
        onAllow={() => void allowConsent()}
        onCancel={() => {
          setConsentOpen(false);
          afterConsentRef.current = false;
          setConsentError("");
        }}
      />
    </div>
  );
}
