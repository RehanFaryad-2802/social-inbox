import { randomUUID } from "node:crypto";
import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { uploadLimits } from "@/lib/upload/limits";
import { createPlatforms } from "@/lib/upload/platforms";

const bucket = "post-media";
const mediaTypes = new Set(["video/mp4", "video/quicktime", "image/jpeg", "image/png", "image/webp"]);
const thumbnailTypes = new Set(["image/jpeg", "image/png"]);

type SignRequest = {
  fileName: string;
  contentType: string;
  size: number;
  role: "media" | "thumbnail";
};

function parseRequest(value: unknown): SignRequest | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const body = value as Record<string, unknown>;
  if (
    typeof body.fileName !== "string" ||
    body.fileName.length < 1 ||
    body.fileName.length > 200 ||
    typeof body.contentType !== "string" ||
    typeof body.size !== "number" ||
    !Number.isSafeInteger(body.size) ||
    body.size < 1 ||
    (body.role !== "media" && body.role !== "thumbnail")
  ) return null;

  const allowedTypes = body.role === "thumbnail" ? thumbnailTypes : mediaTypes;
  const maximumSize = body.role === "thumbnail"
    ? createPlatforms.youtube.limits.thumbnailBytes ?? 0
    : uploadLimits.videoBytes;
  if (!allowedTypes.has(body.contentType) || body.size > maximumSize) return null;
  if (
    body.role === "thumbnail" &&
    !/\.(jpe?g|png)$/i.test(body.fileName)
  ) return null;
  if (
    body.role === "media" &&
    ((body.contentType.startsWith("video/") && !/\.(mp4|mov)$/i.test(body.fileName)) ||
      (body.contentType.startsWith("image/") && !/\.(jpe?g|png|webp)$/i.test(body.fileName)))
  ) return null;

  return {
    fileName: body.fileName,
    contentType: body.contentType,
    size: body.size,
    role: body.role,
  };
}

function safeFileName(fileName: string) {
  const lastSegment = fileName.split(/[\\/]/).pop() || "upload";
  return lastSegment.normalize("NFKC").replace(/[^\w.-]/g, "_").slice(0, 120) || "upload";
}

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > 4096) {
    return NextResponse.json({ error: "The upload request is too large." }, { status: 413 });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "The upload request was invalid." }, { status: 400 });
  }
  const input = parseRequest(payload);
  if (!input) {
    return NextResponse.json({ error: "Choose an allowed file type and size." }, { status: 400 });
  }

  try {
    const supabase = getSupabaseAdmin();
    const path = `${session.user.id}/${randomUUID()}/${safeFileName(input.fileName)}`;
    const { data: signed, error: signedError } = await supabase.storage
      .from(bucket)
      .createSignedUploadUrl(path, { upsert: false });
    if (signedError) throw new Error(`Could not sign this upload. (${signedError.message})`);

    const { error: recordError } = await supabase.from("publish_media_uploads").insert({
      user_id: session.user.id,
      storage_path: path,
      content_type: input.contentType,
      file_name: safeFileName(input.fileName),
      byte_size: input.size,
      file_role: input.role,
    });
    if (recordError) throw new Error(`Could not register this upload. (${recordError.message})`);

    return NextResponse.json({
      uploadUrl: signed.signedUrl,
      path,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({
      error: error instanceof Error ? error.message : "Could not prepare this upload.",
    }, { status: 503 });
  }
}
