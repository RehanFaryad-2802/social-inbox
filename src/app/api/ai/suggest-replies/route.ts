import { createHash } from "node:crypto";
import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import {
  AiProviderError,
  createHumanReviewSuggestion,
  getAiProviderConfig,
  getAiProviderName,
  parseAiSuggestionResponse,
  requestAiSuggestions,
  sanitizeAiMessages,
  type AiProviderConfig,
  type AiKind,
  type AiMessageRole,
  type AiSuggestionResult,
  type AiTone,
} from "@/lib/ai-replies";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import type { PlatformName } from "@/lib/platforms/types";

const maxRequestBytes = 20 * 1024;
const allowedPlatforms: PlatformName[] = [
  "youtube",
  "facebook",
  "instagram",
  "tiktok",
  "gmail",
];
const allowedKinds: AiKind[] = ["dm", "comment", "mail"];
const allowedTones: AiTone[] = ["friendly", "professional", "short"];

type SuggestionRequest = {
  platform: PlatformName;
  kind: AiKind;
  threadId: string;
  lastMessageId: string;
  tone: AiTone;
  messages: Array<{ role: AiMessageRole; text: string; time: string }>;
};

class RequestBodyError extends Error {
  constructor(readonly code: "too_large" | "invalid_json") {
    super(code);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function logRequest(status: number, startedAt: number, errorCode?: string) {
  console.info("[ai-suggest]", {
    status,
    durationMs: Date.now() - startedAt,
    ...(errorCode ? { errorCode } : {}),
  });
}

function respond(
  status: number,
  startedAt: number,
  body: Record<string, unknown>,
  errorCode?: string,
) {
  logRequest(status, startedAt, errorCode);
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function errorResponse(
  code: string,
  startedAt: number,
  status: number,
  message: string,
  details: string,
) {
  return respond(status, startedAt, {
    error: { code, message, details },
  }, code);
}

async function readLimitedBody(request: Request) {
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maxRequestBytes) {
    throw new RequestBodyError("too_large");
  }
  if (!request.body) throw new RequestBodyError("invalid_json");

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxRequestBytes) {
      await reader.cancel();
      throw new RequestBodyError("too_large");
    }
    chunks.push(value);
  }
  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return new TextDecoder().decode(combined);
  } catch {
    throw new RequestBodyError("invalid_json");
  }
}

function parseRequest(value: unknown): SuggestionRequest | null {
  if (!isRecord(value)) return null;
  const { platform, kind, threadId, lastMessageId, tone, messages } = value;
  if (
    typeof platform !== "string" ||
    !allowedPlatforms.includes(platform as PlatformName) ||
    typeof kind !== "string" ||
    !allowedKinds.includes(kind as AiKind) ||
    typeof tone !== "string" ||
    !allowedTones.includes(tone as AiTone) ||
    typeof threadId !== "string" ||
    threadId.length === 0 ||
    threadId.length > 256 ||
    typeof lastMessageId !== "string" ||
    lastMessageId.length === 0 ||
    lastMessageId.length > 256 ||
    !Array.isArray(messages) ||
    messages.length === 0 ||
    messages.length > 100
  ) {
    return null;
  }
  if (
    (kind === "mail" && platform !== "gmail") ||
    (kind !== "mail" && platform === "gmail")
  ) {
    return null;
  }

  const validMessages = messages.every((message) =>
    isRecord(message) &&
    (message.role === "me" || message.role === "them") &&
    typeof message.text === "string" &&
    typeof message.time === "string" &&
    message.time.length <= 100
  );
  if (!validMessages) return null;

  return {
    platform: platform as PlatformName,
    kind: kind as AiKind,
    threadId,
    lastMessageId,
    tone: tone as AiTone,
    messages: messages as SuggestionRequest["messages"],
  };
}

function isSuggestionResult(value: unknown): value is AiSuggestionResult {
  if (!isRecord(value) || typeof value.needsHuman !== "boolean" ||
      !Array.isArray(value.suggestions)) return false;
  if (value.needsHuman) {
    return value.suggestions.length === 1 &&
      isRecord(value.suggestions[0]) &&
      typeof value.suggestions[0].label === "string" &&
      typeof value.suggestions[0].text === "string";
  }
  if (value.suggestions.length === 0) return true;
  return value.suggestions.length === 3 &&
    value.suggestions.every((suggestion) =>
      isRecord(suggestion) &&
      typeof suggestion.label === "string" &&
      typeof suggestion.text === "string"
    );
}

function providerErrorResponse(error: AiProviderError, startedAt: number) {
  if (error.code === "missing_key") {
    return errorResponse(
      error.code,
      startedAt,
      503,
      "AI reply suggestions are not configured right now.",
      "Set AI_API_KEY on the server.",
    );
  }
  if (error.code === "invalid_provider") {
    return errorResponse(
      error.code,
      startedAt,
      503,
      "AI reply suggestions are temporarily unavailable.",
      "AI_PROVIDER must be gemini or anthropic.",
    );
  }
  if (error.code === "free_limit") {
    return errorResponse(
      error.code,
      startedAt,
      429,
      "The free AI limit is reached. Try again in a minute.",
      "Gemini returned a quota or rate-limit response after one retry.",
    );
  }
  if (error.code === "bad_response") {
    return errorResponse(
      error.code,
      startedAt,
      502,
      "The AI returned an unusable reply. Please try again.",
      "The response did not match the required JSON format.",
    );
  }
  if (error.code === "provider_timeout") {
    return errorResponse(
      error.code,
      startedAt,
      504,
      "Suggestions are taking too long. Please try again.",
      "The provider request exceeded the 15 second timeout.",
    );
  }
  return errorResponse(
    error.code,
    startedAt,
    502,
    "Suggestions could not be created right now. Please try again.",
    "The configured provider request failed.",
  );
}

export async function GET() {
  const startedAt = Date.now();
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return errorResponse("not_signed_in", startedAt, 401, "Please sign in first.", "Authentication is required.");
  }
  return respond(200, startedAt, { providerName: getAiProviderName() });
}

export async function POST(request: Request) {
  const startedAt = Date.now();
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return errorResponse("not_signed_in", startedAt, 401, "Please sign in first.", "Authentication is required.");
  }

  let payload: unknown;
  try {
    payload = JSON.parse(await readLimitedBody(request));
  } catch (error) {
    if (error instanceof RequestBodyError && error.code === "too_large") {
      return errorResponse(
        "request_too_large",
        startedAt,
        413,
        "This conversation is too large to process.",
        "The request body must be no larger than 20 KB.",
      );
    }
    return errorResponse(
      "invalid_request",
      startedAt,
      400,
      "The suggestion request was invalid.",
      "Provide a valid JSON request body.",
    );
  }

  const input = parseRequest(payload);
  if (!input) {
    return errorResponse(
      "invalid_request",
      startedAt,
      400,
      "The suggestion request was invalid.",
      "Check the platform, message kind, tone, and thread messages.",
    );
  }
  const messages = sanitizeAiMessages(input.messages, input.kind);
  if (messages.length === 0) {
    return errorResponse(
      "empty_messages",
      startedAt,
      400,
      "There is no message text to suggest a reply for.",
      "The selected messages were empty after removing quoted text and sensitive details.",
    );
  }

  let supabase;
  try {
    supabase = getSupabaseAdmin();
  } catch {
    return errorResponse(
      "storage_unavailable",
      startedAt,
      503,
      "AI reply suggestions are temporarily unavailable.",
      "Supabase server configuration is unavailable.",
    );
  }

  const userId = session.user.id;
  const { data: settings, error: settingsError } = await supabase
    .from("social_inbox_settings")
    .select("ai_suggestions_enabled, ai_consent_accepted")
    .eq("user_id", userId)
    .maybeSingle();
  if (settingsError) {
    return errorResponse(
      "settings_unavailable",
      startedAt,
      503,
      "AI reply suggestions are temporarily unavailable.",
      `Could not read settings (database code: ${settingsError.code || "unknown"}).`,
    );
  }
  if (!settings?.ai_suggestions_enabled || !settings?.ai_consent_accepted) {
    return errorResponse(
      "consent_required",
      startedAt,
      403,
      "Turn on AI reply suggestions and accept the privacy notice in Settings first.",
      "AI suggestions are disabled until the account owner enables them and accepts the consent notice.",
    );
  }

  const humanReviewResult = createHumanReviewSuggestion(messages, input.kind);


  const { data: withinLimit, error: limitError } = await supabase.rpc(
    "consume_social_inbox_ai_suggestion",
    { target_user_id: userId },
  );
  if (limitError) {
    return errorResponse(
      "rate_limit_unavailable",
      startedAt,
      503,
      "AI reply suggestions are temporarily unavailable.",
      `Could not check the request limit (database code: ${limitError.code || "unknown"}).`,
    );
  }
  if (withinLimit !== true) {
    return errorResponse(
      "rate_limited",
      startedAt,
      429,
      "You have reached the 10-suggestions-per-hour limit. Try again later.",
      "The account limit is 10 requests per hour.",
    );
  }

  const now = new Date();
  const { error: pruneError } = await supabase
    .from("social_inbox_ai_suggestion_cache")
    .delete()
    .lt("expires_at", now.toISOString());
  if (pruneError) {
    return errorResponse(
      "cache_unavailable",
      startedAt,
      503,
      "AI reply suggestions are temporarily unavailable.",
      `Could not access the suggestion cache (database code: ${pruneError.code || "unknown"}).`,
    );
  }

  const cacheKey = createHash("sha256")
    .update(JSON.stringify([
      input.platform,
      input.kind,
      input.threadId,
      input.lastMessageId,
      input.tone,
    ]))
    .digest("hex");
  const { data: cached, error: cacheReadError } = await supabase
    .from("social_inbox_ai_suggestion_cache")
    .select("suggestions, needs_human")
    .eq("user_id", userId)
    .eq("cache_key", cacheKey)
    .gt("expires_at", now.toISOString())
    .maybeSingle();
  if (cacheReadError) {
    return errorResponse(
      "cache_unavailable",
      startedAt,
      503,
      "AI reply suggestions are temporarily unavailable.",
      `Could not read the suggestion cache (database code: ${cacheReadError.code || "unknown"}).`,
    );
  }
  if (cached) {
    const cachedResult = {
      suggestions: cached.suggestions,
      needsHuman: cached.needs_human,
    };
    if (isSuggestionResult(cachedResult)) {
      return respond(200, startedAt, cachedResult);
    }
  }

  try {
    let result: AiSuggestionResult;
    if (humanReviewResult) {
      result = humanReviewResult;
    } else {
      let providerConfig: AiProviderConfig;
      try {
        providerConfig = getAiProviderConfig();
      } catch (error) {
        if (error instanceof AiProviderError) return providerErrorResponse(error, startedAt);
        return errorResponse(
          "provider_unavailable",
          startedAt,
          503,
          "AI reply suggestions are temporarily unavailable.",
          "The provider configuration could not be read.",
        );
      }
      const providerResult = await requestAiSuggestions(
        providerConfig,
        messages,
        input.kind,
        input.tone,
      );
      result = providerResult.blocked
        ? { suggestions: [], needsHuman: false }
        : parseAiSuggestionResponse(providerResult.text, input.kind);
    }
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    const { error: cacheWriteError } = await supabase
      .from("social_inbox_ai_suggestion_cache")
      .upsert({
        user_id: userId,
        cache_key: cacheKey,
        suggestions: result.suggestions,
        needs_human: result.needsHuman,
        expires_at: expiresAt,
      }, { onConflict: "user_id,cache_key" });
    if (cacheWriteError) {
      return errorResponse(
        "cache_unavailable",
        startedAt,
        503,
        "Suggestions were created but could not be saved. Please try again.",
        `Could not save the suggestion cache (database code: ${cacheWriteError.code || "unknown"}).`,
      );
    }
    return respond(
      200,
      startedAt,
      result.suggestions.length === 0
        ? { ...result, message: "No suggestion for this message. Write your own reply." }
        : result,
    );
  } catch (error) {
    if (error instanceof AiProviderError) return providerErrorResponse(error, startedAt);
    return errorResponse(
      "provider_failed",
      startedAt,
      502,
      "Suggestions could not be created right now. Please try again.",
      "The configured provider returned an unexpected response.",
    );
  }
}
