import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import type { PlatformName } from "@/lib/platforms/types";

type MessageRef = {
  platform: PlatformName;
  id: string;
};

type StateAction = "read" | "star" | "unstar" | "done" | "undone" | "replied";

const platforms: PlatformName[] = ["youtube", "facebook", "instagram"];

function isMessageRef(value: unknown): value is MessageRef {
  if (!value || typeof value !== "object") return false;
  const ref = value as Record<string, unknown>;
  return (
    typeof ref.id === "string" &&
    ref.id.length > 0 &&
    ref.id.length <= 512 &&
    platforms.includes(ref.platform as PlatformName)
  );
}

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  let body: { items?: unknown; action?: StateAction };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "The inbox state request was invalid." }, { status: 400 });
  }

  const action = body.action ?? "read";
  if (!["read", "star", "unstar", "done", "undone", "replied"].includes(action)) {
    return NextResponse.json({ error: "That inbox action is not supported." }, { status: 400 });
  }
  if (
    !Array.isArray(body.items) ||
    body.items.length === 0 ||
    body.items.length > 5000 ||
    !body.items.every(isMessageRef)
  ) {
    return NextResponse.json({ error: "Choose valid inbox items to mark as read." }, { status: 400 });
  }

  const uniqueItems = [
    ...new Map(
      (body.items as MessageRef[]).map((item) => [
        `${item.platform}:${item.id}`,
        item,
      ]),
    ).values(),
  ];
  const supabase = getSupabaseAdmin();

  for (let offset = 0; offset < uniqueItems.length; offset += 500) {
    const chunk = uniqueItems.slice(offset, offset + 500);
    for (const platform of platforms) {
      const platformItems = chunk.filter((item) => item.platform === platform);
      if (platformItems.length === 0) continue;

      const { data: existingStates, error: lookupError } = await supabase
        .from("inbox_message_state")
        .select("message_id,is_read,is_done,is_starred,is_replied")
        .eq("user_id", session.user.id)
        .eq("platform", platform)
        .in("message_id", platformItems.map((item) => item.id));
      if (lookupError) {
        return NextResponse.json(
          { error: `Could not load inbox status. Run the inbox state SQL migrations. (${lookupError.message})` },
          { status: 503 },
        );
      }

      const existingById = new Map(
        (existingStates ?? []).map((state) => [state.message_id, state]),
      );
      const rows = platformItems.map((item) => {
        const existing = existingById.get(item.id);
        const state = {
          is_read: existing?.is_read ?? false,
          is_done: existing?.is_done ?? false,
          is_starred: existing?.is_starred ?? false,
          is_replied: existing?.is_replied ?? false,
        };
        if (action === "read") state.is_read = true;
        if (action === "star") state.is_starred = true;
        if (action === "unstar") state.is_starred = false;
        if (action === "done") state.is_done = true;
        if (action === "undone") state.is_done = false;
        if (action === "replied") state.is_replied = true;
        return {
          user_id: session.user.id,
          platform: item.platform,
          message_id: item.id,
          ...state,
          updated_at: new Date().toISOString(),
        };
      });

      const { error } = await supabase
        .from("inbox_message_state")
        .upsert(rows, { onConflict: "user_id,platform,message_id" });
      if (error) {
        return NextResponse.json(
          { error: `Could not save inbox status. Run the inbox state SQL migrations. (${error.message})` },
          { status: 503 },
        );
      }
    }
  }

  return NextResponse.json({ ok: true });
}
