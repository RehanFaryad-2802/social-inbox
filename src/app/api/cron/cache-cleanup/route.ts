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
  return NextResponse.json({ ok: true });
}
