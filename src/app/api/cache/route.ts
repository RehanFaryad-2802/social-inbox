import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import type { PlatformName } from "@/lib/platforms/types";

const platforms: PlatformName[] = ["youtube", "facebook", "instagram", "tiktok", "gmail"];

export async function DELETE(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }
  const platformParam = new URL(request.url).searchParams.get("platform");
  if (platformParam && !platforms.includes(platformParam as PlatformName)) {
    return NextResponse.json({ error: "That platform is not supported." }, { status: 400 });
  }

  const supabase = getSupabaseAdmin();
  let itemDelete = supabase
    .from("social_inbox_cache_items")
    .delete()
    .eq("user_id", session.user.id);
  let syncDelete = supabase
    .from("social_inbox_cache_sync")
    .delete()
    .eq("user_id", session.user.id);
  if (platformParam) {
    itemDelete = itemDelete.eq("platform", platformParam);
    syncDelete = syncDelete.eq("platform", platformParam);
  }
  const { error: itemError } = await itemDelete;
  if (itemError) {
    return NextResponse.json({ error: `Could not clear cached items. (${itemError.message})` }, { status: 503 });
  }
  const { error: syncError } = await syncDelete;
  if (syncError) {
    return NextResponse.json({ error: `Cached items were cleared, but sync data could not be removed. (${syncError.message})` }, { status: 503 });
  }
  return NextResponse.json({ ok: true });
}
