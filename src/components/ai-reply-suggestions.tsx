"use client";

import { useId, useState } from "react";
import { Sparkles } from "lucide-react";
import AiConsentDialog from "@/components/ai-consent-dialog";
import { useAiSuggestionsSettings } from "@/components/ai-suggestions-provider";
import type {
  AiConversationMessage,
  AiKind,
  AiReplySuggestion,
  AiTone,
} from "@/lib/ai-replies";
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
    tone: AiTone;
  },
) {
  const selected = messages.slice(-10).map((message) => ({
    role: message.role,
    text: message.text.slice(0, 1000),
    time: message.time,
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
  blocked = false,
  onApply,
}: {
  platform: PlatformName;
  kind: AiKind;
  threadId: string;
  lastMessageId: string;
  messages: AiConversationMessage[];
  blocked?: boolean;
  onApply: (text: string) => void;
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
  const [panelOpen, setPanelOpen] = useState(false);
  const [consentOpen, setConsentOpen] = useState(false);
  const [afterConsent, setAfterConsent] = useState(false);
  const [tone, setTone] = useState<AiTone>("friendly");
  const [suggestions, setSuggestions] = useState<AiReplySuggestion[]>([]);
  const [needsHuman, setNeedsHuman] = useState(false);
  const [loading, setLoading] = useState(false);
  const [emptyMessage, setEmptyMessage] = useState("");
  const [error, setError] = useState<SuggestionError | null>(null);
  const [showDetails, setShowDetails] = useState(false);
  const [consentError, setConsentError] = useState("");

  async function generate() {
    setPanelOpen(true);
    setLoading(true);
    setError(null);
    setEmptyMessage("");
    setSuggestions([]);
    setNeedsHuman(false);
    setShowDetails(false);
    try {
      const requestContext = { platform, kind, threadId, lastMessageId, tone };
      const response = await fetch("/api/ai/suggest-replies", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...requestContext,
          messages: boundedRequestMessages(messages, requestContext),
        }),
      });
      const result = await response.json() as {
        suggestions?: AiReplySuggestion[];
        needsHuman?: boolean;
        message?: string;
        error?: SuggestionError;
      };
      if (!response.ok) {
        setError({
          message: result.error?.message || "Suggestions could not be created right now. Please try again.",
          details: result.error?.details || "The suggestion request failed.",
        });
      } else if (!Array.isArray(result.suggestions) || result.suggestions.length === 0) {
        setEmptyMessage(result.message || "No suggestion for this message. Write your own reply.");
      } else {
        setSuggestions(result.suggestions);
        setNeedsHuman(result.needsHuman === true);
      }
    } catch (cause) {
      setError({
        message: "Suggestions could not be created right now. Please try again.",
        details: cause instanceof Error ? cause.message : "The request could not reach the server.",
      });
    } finally {
      setLoading(false);
    }
  }

  async function onSuggestClick() {
    if (blocked || settingsLoading || loading) return;
    setConsentError("");
    if (!storageAvailable) {
      setPanelOpen(true);
      setError({
        message: "AI suggestions are unavailable until account settings storage is configured.",
        details: "Apply the Supabase AI reply suggestions migration, then try again.",
      });
      return;
    }
    if (!consentAccepted) {
      setAfterConsent(true);
      setConsentOpen(true);
      return;
    }
    if (!enabled) {
      try {
        const result = await savePreferences(true, true);
        if (!result.storageAvailable) {
          setPanelOpen(true);
          setError({
            message: "AI suggestions are unavailable until account settings storage is configured.",
            details: "Apply the Supabase AI reply suggestions migration, then try again.",
          });
          return;
        }
      } catch (cause) {
        setPanelOpen(true);
        setError({
          message: "Could not enable AI reply suggestions.",
          details: cause instanceof Error ? cause.message : "The settings update failed.",
        });
        return;
      }
    }
    await generate();
  }

  async function allowConsent() {
    setConsentError("");
    try {
      const result = await savePreferences(true, true);
      if (!result.storageAvailable) {
        setConsentOpen(false);
        setAfterConsent(false);
        setPanelOpen(true);
        setError({
          message: "AI suggestions are unavailable until account settings storage is configured.",
          details: "Apply the Supabase AI reply suggestions migration, then try again.",
        });
        return;
      }
      setConsentOpen(false);
      if (afterConsent) await generate();
    } catch {
      setConsentError("Could not save your AI consent. Please try again.");
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => void onSuggestClick()}
        disabled={blocked || settingsLoading || loading || settingsSaving}
        title={blocked ? "Replies are blocked by the platform's reply window." : undefined}
        className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-emerald-700/40 bg-emerald-600/10 px-3 text-sm font-semibold text-emerald-800 hover:bg-emerald-600/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-500 dark:text-emerald-200 disabled:cursor-not-allowed disabled:opacity-45"
      >
        <Sparkles className="h-4 w-4" />
        Suggest reply
      </button>

      {panelOpen && (
        <section
          aria-label="AI reply suggestions"
          className="basis-full rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-[var(--foreground)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-xs font-medium text-[var(--muted)]">
              Tone
              <select
                value={tone}
                onChange={(event) => setTone(event.target.value as AiTone)}
                disabled={loading}
                className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-sm text-[var(--foreground)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-500"
              >
                <option value="friendly">Friendly</option>
                <option value="professional">Professional</option>
                <option value="short">Short</option>
              </select>
            </label>
            <span className="text-xs text-[var(--muted)]">AI draft. Check before sending.</span>
          </div>

          {loading && (
            <div className="mt-3 space-y-2" role="status" aria-label="Generating reply suggestions">
              <span className="sr-only">Generating reply suggestions...</span>
              {[0, 1, 2].map((item) => (
                <div key={item} className="h-14 animate-pulse rounded-lg bg-[var(--surface-muted)] motion-reduce:animate-none" />
              ))}
            </div>
          )}

          {needsHuman && (
            <p role="note" className="mt-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-[var(--foreground)]">
              This message may need your personal attention.
            </p>
          )}
          {suggestions.length > 0 && (
            <div className="mt-3 space-y-2">
              {suggestions.map((suggestion, index) => (
                <button
                  type="button"
                  key={`${suggestion.label}-${index}`}
                  onClick={() => onApply(suggestion.text)}
                  className="block w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 text-left hover:border-emerald-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-500"
                >
                  <span className="block text-xs font-bold text-emerald-700 dark:text-emerald-300">
                    {suggestion.label}
                  </span>
                  <span className="mt-1 block whitespace-pre-wrap text-sm leading-5 text-[var(--foreground)]">
                    {suggestion.text}
                  </span>
                  <span className="mt-2 block text-xs font-semibold text-[var(--muted)]">
                    Use this draft
                  </span>
                </button>
              ))}
            </div>
          )}
          {emptyMessage && <p role="status" className="mt-3 text-sm text-[var(--muted)]">{emptyMessage}</p>}
          {error && (
            <div role="alert" className="status-banner status-banner-error mt-3 rounded-lg px-3 py-2 text-sm">
              <p>{error.message}</p>
              <button
                type="button"
                aria-expanded={showDetails}
                aria-controls={errorDetailsId}
                onClick={() => setShowDetails((current) => !current)}
                className="mt-1 text-xs font-semibold underline underline-offset-2"
              >
                {showDetails ? "Hide details" : "Details"}
              </button>
              <p id={errorDetailsId} hidden={!showDetails} className="mt-1 break-words text-xs">
                {error.details}
              </p>
            </div>
          )}

          <div className="mt-3 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => void generate()}
              disabled={loading || blocked || settingsSaving}
              className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
            >
              Regenerate
            </button>
            <button
              type="button"
              onClick={() => setPanelOpen(false)}
              className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-semibold"
            >
              Close
            </button>
          </div>
        </section>
      )}

      <AiConsentDialog
        open={consentOpen}
        providerName={providerName}
        saving={settingsSaving}
        error={consentError}
        onAllow={() => void allowConsent()}
        onCancel={() => {
          setConsentOpen(false);
          setAfterConsent(false);
          setConsentError("");
        }}
      />
    </>
  );
}
