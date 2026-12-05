import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  const { data, count, error } = await getSupabaseAdmin()
    .from("notifications")
    .select("id,platform,message_id,message_text,sender_name,conversation_id,created_at", {
      count: "exact",
    })
    .eq("user_id", session.user.id)
    .eq("is_read", false)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) {
    console.error("Could not load notifications:", error);
    return NextResponse.json({ error: "Notifications could not be loaded." }, { status: 503 });
  }

  return NextResponse.json(
    { notifications: data ?? [], unreadCount: count ?? 0 },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function PATCH(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "The notification request is invalid." }, { status: 400 });
  }
  const id = body && typeof body === "object" && "id" in body
    ? (body as { id?: unknown }).id
    : undefined;
  if (typeof id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    return NextResponse.json({ error: "The notification identifier is invalid." }, { status: 400 });
  }

  const { data, error } = await getSupabaseAdmin()
    .from("notifications")
    .update({ is_read: true })
    .eq("id", id)
    .eq("user_id", session.user.id)
    .select("id")
    .maybeSingle();
  if (error) {
    console.error("Could not mark notification as read:", error);
    return NextResponse.json({ error: "The notification could not be marked as read." }, { status: 503 });
  }
  if (!data) {
    return NextResponse.json({ error: "Notification not found." }, { status: 404 });
  }

  return NextResponse.json({ success: true });
}
