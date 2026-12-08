import { createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

export const publishMediaBucket = "post-media";

export type PublishMediaFile = {
  storagePath: string;
  fileName: string;
  contentType: string;
  size: number;
  role: "media" | "thumbnail";
  type: "video" | "image";
  width: number | null;
  height: number | null;
  duration: number | null;
};

export async function createJobMediaUrl(
  supabase: SupabaseClient,
  userId: string,
  jobId: string,
  fileIndex: number,
) {
  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  const configuredOrigin = process.env.NEXTAUTH_URL;
  if (!configuredOrigin) throw new Error("NEXTAUTH_URL is required for public media links.");
  const origin = new URL(configuredOrigin);
  const isLocal = origin.hostname === "localhost" || origin.hostname === "127.0.0.1";
  if (origin.protocol !== "https:" && !isLocal) {
    throw new Error("NEXTAUTH_URL must use HTTPS to serve publishing media.");
  }

  const { error } = await supabase.from("publish_media_tokens").insert({
    user_id: userId,
    job_id: jobId,
    token_hash: tokenHash,
    expires_at: expiresAt,
  });
  if (error) throw new Error(`Could not create a temporary media link. (${error.message})`);

  const url = new URL(`/api/media/${token}`, origin);
  url.searchParams.set("file", String(fileIndex));
  return { url: url.toString(), expiresAt };
}

export async function cleanupJobMedia(supabase: SupabaseClient, jobId: string) {
  const { data: uploads, error: lookupError } = await supabase
    .from("publish_media_uploads")
    .select("id,storage_path")
    .eq("job_id", jobId);
  if (lookupError) throw new Error(`Could not load temporary job media. (${lookupError.message})`);

  const paths = (uploads ?? []).map((upload) => upload.storage_path as string);
  if (paths.length > 0) {
    const { error: removeError } = await supabase.storage
      .from(publishMediaBucket)
      .remove(paths);
    if (removeError) throw new Error(`Could not delete published media. (${removeError.message})`);
  }

  const { error: uploadDeleteError } = await supabase
    .from("publish_media_uploads")
    .delete()
    .eq("job_id", jobId);
  if (uploadDeleteError) throw new Error(`Could not remove temporary upload records. (${uploadDeleteError.message})`);

  const { error: tokenDeleteError } = await supabase
    .from("publish_media_tokens")
    .delete()
    .eq("job_id", jobId);
  if (tokenDeleteError) throw new Error(`Could not revoke temporary media links. (${tokenDeleteError.message})`);
}

export async function refreshPublishJobStatus(
  supabase: SupabaseClient,
  jobId: string,
) {
  const { data: targets, error: targetsError } = await supabase
    .from("publish_targets")
    .select("status")
    .eq("job_id", jobId);
  if (targetsError) throw new Error(`Could not refresh publish job status. (${targetsError.message})`);
  if (!targets || targets.length === 0) return;

  const statuses = targets.map((target) => target.status as string);
  const successful = (status: string) => status === "published" || status === "published_privately";
  const allPublished = statuses.every(successful);
  const allTerminal = statuses.every((status) => successful(status) || status === "failed");
  const nextStatus = allPublished
    ? "completed"
    : allTerminal
      ? statuses.some(successful) ? "partial" : "failed"
      : statuses.some((status) => status === "uploading" || status === "processing")
        ? "running"
        : "waiting";

  const { error: updateError } = await supabase
    .from("publish_jobs")
    .update({ status: nextStatus })
    .eq("id", jobId);
  if (updateError) throw new Error(`Could not save publish job status. (${updateError.message})`);

  if (allPublished) await cleanupJobMedia(supabase, jobId);
}
