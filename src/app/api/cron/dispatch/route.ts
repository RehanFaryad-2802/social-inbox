import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

export const maxDuration = 60;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "CRON_SECRET is not configured." }, { status: 503 });
  }
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const originValue = process.env.NEXTAUTH_URL;
  if (!originValue) {
    return NextResponse.json({ error: "NEXTAUTH_URL is not configured." }, { status: 503 });
  }
  let origin: URL;
  try {
    origin = new URL(originValue);
  } catch {
    return NextResponse.json({ error: "NEXTAUTH_URL is invalid." }, { status: 503 });
  }
  const isLocal = origin.hostname === "localhost" || origin.hostname === "127.0.0.1";
  if (origin.protocol !== "https:" && !isLocal) {
    return NextResponse.json({ error: "NEXTAUTH_URL must use HTTPS." }, { status: 503 });
  }

  const { data: dueTargets, error } = await getSupabaseAdmin()
    .from("publish_targets")
    .select("id")
    .in("platform", ["instagram", "tiktok"])
    .eq("status", "scheduled")
    .lte("scheduled_at", new Date().toISOString())
    .order("scheduled_at", { ascending: true })
    .limit(25);
  if (error) {
    return NextResponse.json({ error: "Could not load scheduled posts." }, { status: 503 });
  }

  const results = await Promise.all((dueTargets ?? []).map(async (target) => {
    try {
      const runnerUrl = new URL(
        `/api/publish/${encodeURIComponent(target.id)}/run`,
        origin,
      );
      const response = await fetch(runnerUrl, {
        method: "POST",
        headers: { Authorization: `Bearer ${secret}` },
        cache: "no-store",
      });
      if (response.status === 202 || response.ok) return "dispatched";
      if (response.status === 409) return "skipped";
      return "failed";
    } catch {
      return "failed";
    }
  }));
  const dispatched = results.filter((result) => result === "dispatched").length;
  const skipped = results.filter((result) => result === "skipped").length;
  const failed = results.filter((result) => result === "failed").length;
  return NextResponse.json(
    { checked: results.length, dispatched, skipped, failed },
    { status: failed > 0 ? 503 : 200 },
  );
}
