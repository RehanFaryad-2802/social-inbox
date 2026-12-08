import { createHash } from "node:crypto";
import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import {
  AiProviderError,
  createHumanReviewSuggestion,
  getAiProviderConfig,
  getAiProviderName,
  parseAiReplyResponse,
  requestAiSuggestions,
  sanitizeAiReplyStyle,
  sanitizeAiMessages,
  type AiProviderConfig,
  type AiKind,
  type AiMessageRole,
  type AiReplyResult,
} from "@/lib/ai-replies";
import { consumeAiDailyLimit } from "@/lib/ai-daily-limit";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import type { PlatformName } from "@/lib/platforms/types";

const maxRequestBytes = 20 * 1024;
const previewMessages = [{
  role: "them" as const,
  text: "I really enjoyed this video. How did you get started with your channel?",
  time: "2026-01-01T12:00:00.000Z",
}];
const allowedPlatforms: PlatformName[] = [
  "youtube",
  "facebook",
  "instagram",
  "tiktok",
  "gmail",
];
const allowedKinds: AiKind[] = ["dm", "comment", "mail"];
type SuggestionRequest = {
  platform: PlatformName;
  kind: AiKind;
  threadId: string;
  lastMessageId: string;
  bypassCache: boolean;
  preview: boolean;
  previewStyle?: ReturnType<typeof sanitizeAiReplyStyle>;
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
  if (value.preview !== undefined && typeof value.preview !== "boolean") return null;
  if (value.bypassCache !== undefined && typeof value.bypassCache !== "boolean") return null;
  const preview = value.preview === true;
  if (preview) {
    return {
      platform: "youtube",
      kind: "comment",
      threadId: "style-preview",
      lastMessageId: "fake-youtube-comment-v1",
      bypassCache: true,
      preview: true,
      previewStyle: sanitizeAiReplyStyle(value.aiStyle),
      messages: previewMessages,
    };
  }
  const { platform, kind, threadId, lastMessageId, messages } = value;
  if (
    typeof platform !== "string" ||
    !allowedPlatforms.includes(platform as PlatformName) ||
    typeof kind !== "string" ||
    !allowedKinds.includes(kind as AiKind) ||
    typeof threadId !== "string" ||
    threadId.length === 0 ||
    threadId.length > 256 ||
    typeof lastMessageId !== "string" ||
    lastMessageId.length === 0 ||
    lastMessageId.length > 256 ||
    !Array.isArray(messages) ||
    messages.length === 0 ||
    messages.length > 10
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
    bypassCache: value.bypassCache === true,
    preview: false,
    messages: messages as SuggestionRequest["messages"],
  };
}

function isAiReplyResult(value: unknown): value is AiReplyResult {
  return isRecord(value) &&
    typeof value.reply === "string" &&
    typeof value.needsHuman === "boolean";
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
  if (error.code === "provider_busy") {
    return errorResponse(
      error.code,
      startedAt,
      503,
      "The AI is busy right now. Please try again in a minute.",
      error.providerDetail || "The provider remained unavailable after retries.",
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
    "The AI provider rejected the request. Check Details.",
    error.providerDetail || "The configured provider request failed.",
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
      "Check the platform, message kind, style preferences, and thread messages.",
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
  let settings: {
    ai_suggestions_enabled?: boolean;
    ai_consent_accepted?: boolean;
    ai_style?: unknown;
  } | null = null;
  if (!input.preview) {
    const { data, error: settingsError } = await supabase
      .from("social_inbox_settings")
      .select("ai_suggestions_enabled, ai_consent_accepted, ai_style")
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
    settings = data;
  }
  if (!input.preview && (!settings?.ai_suggestions_enabled || !settings?.ai_consent_accepted)) {
    return errorResponse(
      "consent_required",
      startedAt,
      403,
      "Turn on AI reply suggestions and accept the privacy notice in Settings first.",
      "AI suggestions are disabled until the account owner enables them and accepts the consent notice.",
    );
  }

  const style = input.preview
    ? input.previewStyle ?? sanitizeAiReplyStyle(null)
    : sanitizeAiReplyStyle(settings?.ai_style);
  const humanReviewResult = createHumanReviewSuggestion(messages, input.kind, style);


  const cacheKey = createHash("sha256")
    .update(JSON.stringify([
      input.platform,
      input.kind,
      input.threadId,
      input.lastMessageId,
      style,
    ]))
    .digest("hex");
  if (!input.bypassCache && !input.preview) {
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
      const cachedReply = isRecord(cached.suggestions) ? cached.suggestions.reply : null;
      const cachedResult = {
        reply: cachedReply,
        needsHuman: cached.needs_human,
      };
      if (isAiReplyResult(cachedResult)) {
        return respond(200, startedAt, cachedResult);
      }
    }
  }

  try {
    let result: AiReplyResult;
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
      let dailyUsage: Awaited<ReturnType<typeof consumeAiDailyLimit>>;
      try {
        dailyUsage = await consumeAiDailyLimit(userId);
      } catch (error) {
        return errorResponse(
          "daily_limit_unavailable",
          startedAt,
          503,
          "AI reply suggestions are temporarily unavailable.",
          error instanceof Error ? error.message : "The daily AI limit could not be checked.",
        );
      }
      if (!dailyUsage.allowed) {
        return errorResponse(
          "daily_limit_reached",
          startedAt,
          429,
          `You've reached your daily AI suggestion limit of ${dailyUsage.limit}. Try again after midnight UTC.`,
          `AI_DAILY_LIMIT=${dailyUsage.limit}; this daily limit is shared by reply and post suggestions.`,
        );
      }
      const providerResult = await requestAiSuggestions(
        providerConfig,
        input.platform,
        messages,
        input.kind,
        style,
      );
      result = providerResult.blocked
        ? { reply: "", needsHuman: false }
        : parseAiReplyResponse(providerResult.text, input.platform, input.kind);
    }
    if (!input.bypassCache && !input.preview) {
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
      const { error: cacheWriteError } = await supabase
        .from("social_inbox_ai_suggestion_cache")
        .upsert({
          user_id: userId,
          cache_key: cacheKey,
          suggestions: { reply: result.reply },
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
    }
    return respond(200, startedAt, result.reply
      ? result
      : { ...result, message: "No suggestion for this message. Write your own reply." });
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
