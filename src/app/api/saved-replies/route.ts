import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  const { data, error } = await getSupabaseAdmin()
    .from("saved_replies")
    .select("id,text")
    .eq("user_id", session.user.id)
    .order("created_at", { ascending: false });
  if (error) {
    return NextResponse.json(
      { error: `Could not load saved replies. Run the saved replies SQL migration. (${error.message})` },
      { status: 503 },
    );
  }
  return NextResponse.json({ replies: data ?? [] }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  let body: { text?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Enter a saved reply." }, { status: 400 });
  }
  const text = body.text?.trim();
  if (!text || text.length > 500) {
    return NextResponse.json({ error: "Saved replies must be 1–500 characters." }, { status: 400 });
  }

  const { data, error } = await getSupabaseAdmin()
    .from("saved_replies")
    .insert({ user_id: session.user.id, text })
    .select("id,text")
    .single();
  if (error) {
    return NextResponse.json(
      { error: `Could not save this reply. Run the saved replies SQL migration. (${error.message})` },
      { status: 503 },
    );
  }
  return NextResponse.json({ reply: data }, { status: 201 });
}

export async function DELETE(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }
  const id = new URL(request.url).searchParams.get("id");
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: "Choose a saved reply to delete." }, { status: 400 });
  }

  const { error } = await getSupabaseAdmin()
    .from("saved_replies")
    .delete()
    .eq("user_id", session.user.id)
    .eq("id", id);
  if (error) {
    return NextResponse.json({ error: `Could not delete this saved reply. (${error.message})` }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
