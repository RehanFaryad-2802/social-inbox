import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "CRON_SECRET is not configured." }, { status: 503 });
  }
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const now = new Date().toISOString();
  const supabase = getSupabaseAdmin();
  const { error: itemsError } = await supabase
    .from("social_inbox_cache_items")
    .delete()
    .lt("expires_at", now);
  if (itemsError) {
    return NextResponse.json({ error: `Could not delete expired cache items. (${itemsError.message})` }, { status: 503 });
  }
  const { error: syncError } = await supabase
    .from("social_inbox_cache_sync")
    .delete()
    .lt("expires_at", now);
  if (syncError) {
    return NextResponse.json({ error: `Cache items were cleaned, but expired sync state could not be deleted. (${syncError.message})` }, { status: 503 });
  }

  const { data: expiredUploads, error: uploadsError } = await supabase
    .from("publish_media_uploads")
    .select("id,storage_path")
    .lt("expires_at", now)
    .limit(1000);
  if (uploadsError) {
    return NextResponse.json({
      error: `Expired post media could not be loaded. (${uploadsError.message})`,
    }, { status: 503 });
  }
  const expiredIds = (expiredUploads ?? []).map((upload) => upload.id as string);
  const expiredPaths = (expiredUploads ?? []).map((upload) => upload.storage_path as string);
  for (let index = 0; index < expiredPaths.length; index += 100) {
    const { error: removeError } = await supabase.storage
      .from("post-media")
      .remove(expiredPaths.slice(index, index + 100));
    if (removeError) {
      return NextResponse.json({
        error: `Expired post media could not be deleted. (${removeError.message})`,
      }, { status: 503 });
    }
  }
  if (expiredIds.length > 0) {
    const { error: deleteUploadsError } = await supabase
      .from("publish_media_uploads")
      .delete()
      .in("id", expiredIds);
    if (deleteUploadsError) {
      return NextResponse.json({
        error: `Expired upload records could not be deleted. (${deleteUploadsError.message})`,
      }, { status: 503 });
    }
  }
  const { error: mediaTokenError } = await supabase
    .from("publish_media_tokens")
    .delete()
    .lt("expires_at", now);
  if (mediaTokenError) {
    return NextResponse.json({
      error: `Expired media links could not be revoked. (${mediaTokenError.message})`,
    }, { status: 503 });
  }
  return NextResponse.json({ ok: true });
}
