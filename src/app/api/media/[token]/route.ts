import { createHash } from "node:crypto";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

type MediaFile = {
  storagePath?: string;
  contentType?: string;
  fileName?: string;
  size?: number;
};

function jsonError(status: number) {
  return new Response(null, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

async function serveMedia(request: Request, token: string, method: "GET" | "HEAD") {
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) return jsonError(404);
  const tokenHash = createHash("sha256").update(token).digest("hex");

  try {
    const supabase = getSupabaseAdmin();
    const { data: tokenRow, error: tokenError } = await supabase
      .from("publish_media_tokens")
      .select("job_id,user_id,expires_at")
      .eq("token_hash", tokenHash)
      .maybeSingle();
    if (tokenError || !tokenRow || new Date(tokenRow.expires_at).getTime() <= Date.now()) {
      return jsonError(404);
    }

    const { data: job, error: jobError } = await supabase
      .from("publish_jobs")
      .select("media")
      .eq("id", tokenRow.job_id)
      .maybeSingle();
    if (jobError || !job || !Array.isArray(job.media)) return jsonError(404);
    const fileIndex = new URL(request.url).searchParams.get("file") ?? "0";
    if (!/^\d{1,2}$/.test(fileIndex)) return jsonError(404);
    const media = job.media[Number(fileIndex)] as MediaFile | undefined;
    if (
      !media ||
      typeof media.storagePath !== "string" ||
      !media.storagePath.startsWith(`${tokenRow.user_id}/`)
    ) return jsonError(404);

    const supabaseUrl = process.env.SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!supabaseUrl || !serviceKey) return jsonError(503);
    const storagePath = media.storagePath.split("/").map(encodeURIComponent).join("/");
    const storageUrl = `${supabaseUrl.replace(/\/$/, "")}/storage/v1/object/authenticated/post-media/${storagePath}`;
    const upstreamHeaders = new Headers({
      Authorization: `Bearer ${serviceKey}`,
      apikey: serviceKey,
    });
    const range = request.headers.get("range");
    if (range) upstreamHeaders.set("Range", range);
    const upstream = await fetch(storageUrl, {
      method,
      headers: upstreamHeaders,
      cache: "no-store",
    });
    if (upstream.status === 416) {
      const headers = new Headers({
        "Accept-Ranges": "bytes",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      });
      const contentRange = upstream.headers.get("content-range");
      if (contentRange) headers.set("Content-Range", contentRange);
      return new Response(null, { status: 416, headers });
    }
    if (!upstream.ok && upstream.status !== 206) {
      return jsonError(upstream.status === 404 ? 404 : 502);
    }

    const headers = new Headers({
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, no-store",
      "Content-Type": media.contentType || upstream.headers.get("content-type") || "application/octet-stream",
      "Content-Disposition": "inline",
      "X-Content-Type-Options": "nosniff",
    });
    for (const header of ["content-length", "content-range", "last-modified", "etag"]) {
      const value = upstream.headers.get(header);
      if (value) headers.set(header, value);
    }
    return new Response(method === "HEAD" ? null : upstream.body, {
      status: upstream.status,
      headers,
    });
  } catch {
    return jsonError(502);
  }
}

export async function GET(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  return serveMedia(request, token, "GET");
}

export async function HEAD(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  return serveMedia(request, token, "HEAD");
}
