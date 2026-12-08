import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import {
  AiProviderError,
  getAiProviderConfig,
  requestAiPostInfo,
  sanitizeAiReplyStyle,
} from "@/lib/ai-replies";
import { consumeAiDailyLimit } from "@/lib/ai-daily-limit";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { createPlatforms, type CreateMediaType, type CreatePlatform } from "@/lib/upload/platforms";

const platforms: CreatePlatform[] = ["youtube", "facebook", "instagram", "tiktok"];
const mediaTypes: CreateMediaType[] = ["video", "images", "text"];

type PostInfoRequest = {
  notes: string;
  mediaType: CreateMediaType;
  current: { title: string; description: string; tags: string[] };
  targetPlatform: CreatePlatform;
};

class RequestBodyError extends Error {
  constructor(readonly code: "too_large" | "invalid_json") {
    super(code);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function parseRequest(value: unknown): PostInfoRequest | null {
  if (!isRecord(value) || !isRecord(value.current)) return null;
  const { notes, mediaType, targetPlatform, current } = value;
  if (
    typeof notes !== "string" ||
    notes.length > 300 ||
    typeof mediaType !== "string" ||
    !mediaTypes.includes(mediaType as CreateMediaType) ||
    typeof targetPlatform !== "string" ||
    !platforms.includes(targetPlatform as CreatePlatform) ||
    typeof current.title !== "string" ||
    current.title.length > 5000 ||
    typeof current.description !== "string" ||
    current.description.length > 10_000 ||
    !Array.isArray(current.tags) ||
    current.tags.length > 50 ||
    !current.tags.every((tag) => typeof tag === "string" && tag.length <= 200)
  ) {
    return null;
  }
  return {
    notes,
    mediaType: mediaType as CreateMediaType,
    targetPlatform: targetPlatform as CreatePlatform,
    current: { title: current.title, description: current.description, tags: current.tags },
  };
}

function errorResponse(status: number, message: string, details: string) {
  return NextResponse.json({ error: { message, details } }, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

async function readLimitedBody(request: Request) {
  const maximumBytes = 16 * 1024;
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maximumBytes) {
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
    if (total > maximumBytes) {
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
  return new TextDecoder().decode(combined);
}

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return errorResponse(401, "Please sign in first.", "Authentication is required.");
  }

  let payload: unknown;
  try {
    payload = JSON.parse(await readLimitedBody(request));
  } catch (error) {
    if (error instanceof RequestBodyError && error.code === "too_large") {
      return errorResponse(413, "The suggestion request is too large.", "The request must be no larger than 16 KB.");
    }
    return errorResponse(400, "The suggestion request was invalid.", "Provide a valid JSON request body.");
  }
  const input = parseRequest(payload);
  if (!input) {
    return errorResponse(400, "The suggestion request was invalid.", "Check the notes, fields, media type, and target platform.");
  }

  let supabase;
  try {
    supabase = getSupabaseAdmin();
  } catch {
    return errorResponse(503, "AI suggestions are temporarily unavailable.", "Supabase server configuration is unavailable.");
  }

  const { data: settings, error: settingsError } = await supabase
    .from("social_inbox_settings")
    .select("ai_suggestions_enabled, ai_consent_accepted, ai_style")
    .eq("user_id", session.user.id)
    .maybeSingle();
  if (settingsError) {
    return errorResponse(503, "AI suggestions are temporarily unavailable.", `Could not read settings (database code: ${settingsError.code || "unknown"}).`);
  }
  if (!settings?.ai_suggestions_enabled || !settings.ai_consent_accepted) {
    return errorResponse(403, "Enable AI suggestions and accept the privacy notice in Settings first.", "AI suggestions require account-level consent.");
  }

  try {
    const providerConfig = getAiProviderConfig();
    let dailyUsage: Awaited<ReturnType<typeof consumeAiDailyLimit>>;
    try {
      dailyUsage = await consumeAiDailyLimit(session.user.id);
    } catch (error) {
      return errorResponse(
        503,
        "AI suggestions are temporarily unavailable.",
        error instanceof Error ? error.message : "The daily AI limit could not be checked.",
      );
    }
    if (!dailyUsage.allowed) {
      return errorResponse(
        429,
        `You've reached your daily AI suggestion limit of ${dailyUsage.limit}. Try again after midnight UTC.`,
        `AI_DAILY_LIMIT=${dailyUsage.limit}; this daily limit is shared by reply and post suggestions.`,
      );
    }
    const result = await requestAiPostInfo(
      providerConfig,
      {
        platform: input.targetPlatform,
        mediaType: input.mediaType,
        notes: input.notes,
        current: input.current,
      },
      sanitizeAiReplyStyle(settings.ai_style),
    );
    if (result.blocked) {
      return errorResponse(502, "The AI could not create a post draft.", "The provider blocked or returned an empty response.");
    }

    const json = result.text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
    let suggestion: unknown;
    try {
      suggestion = JSON.parse(json);
    } catch {
      return errorResponse(502, "The AI returned an unusable draft.", "The response did not contain valid JSON.");
    }
    if (
      !isRecord(suggestion) ||
      typeof suggestion.title !== "string" ||
      typeof suggestion.description !== "string" ||
      !Array.isArray(suggestion.tags) ||
      !suggestion.tags.every((tag) => typeof tag === "string")
    ) {
      return errorResponse(502, "The AI returned an unusable draft.", "Expected title, description, and a tags array.");
    }

    const limits = createPlatforms[input.targetPlatform].limits;
    const maxTitle = input.targetPlatform === "tiktok" && input.mediaType === "images"
      ? limits.photoTitle
      : limits.title;
    const maxDescription = input.targetPlatform === "tiktok" && input.mediaType === "images"
      ? limits.photoDescription
      : limits.caption ?? limits.description;
    const tags = suggestion.tags.slice(0, 30).map((tag) => tag.trim()).filter(Boolean);
    if (
      (typeof maxTitle === "number" && suggestion.title.length > maxTitle) ||
      (typeof maxDescription === "number" && suggestion.description.length > maxDescription) ||
      tags.some((tag) => tag.length > (limits.tag ?? 200)) ||
      (typeof limits.tagsTotal === "number" &&
        tags.reduce((total, tag) => total + tag.length + (total > 0 ? 1 : 0), 0) > limits.tagsTotal)
    ) {
      return errorResponse(502, "The AI returned text that exceeds the platform limit.", "Review the platform's field limits and try again.");
    }
    return NextResponse.json({
      title: suggestion.title,
      description: suggestion.description,
      tags,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof AiProviderError) {
      const providerBusy = error.code === "provider_busy";
      const status = providerBusy
        ? 503
        : error.code === "missing_key" || error.code === "invalid_provider"
          ? 503
          : error.code === "provider_timeout"
            ? 504
            : 502;
      return errorResponse(
        status,
        providerBusy
          ? "The AI is busy right now. Please try again in a minute."
          : error.code === "provider_failed"
            ? "The AI provider rejected the request. Check Details."
          : "The AI draft could not be created. Please try again.",
        error.providerDetail || `AI provider error: ${error.code}.`,
      );
    }
    return errorResponse(502, "The AI draft could not be created. Please try again.", "The configured provider request failed.");
  }
}
