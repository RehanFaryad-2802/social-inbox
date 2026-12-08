import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

type StoredError = {
  message: string;
  details: string;
  reconnect: boolean;
};

function parseError(value: string | null): StoredError | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (
      parsed &&
      typeof parsed === "object" &&
      typeof (parsed as Record<string, unknown>).message === "string" &&
      typeof (parsed as Record<string, unknown>).details === "string"
    ) {
      return {
        message: (parsed as Record<string, unknown>).message as string,
        details: (parsed as Record<string, unknown>).details as string,
        reconnect: (parsed as Record<string, unknown>).reconnect === true,
      };
    }
  } catch {
    return { message: "The post could not be published.", details: value, reconnect: false };
  }
  return { message: "The post could not be published.", details: value, reconnect: false };
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ jobId: string }> },
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }
  const { jobId } = await context.params;
  try {
    const supabase = getSupabaseAdmin();
    const { data: job, error: jobError } = await supabase
      .from("publish_jobs")
      .select("id,status,common,created_at")
      .eq("id", jobId)
      .eq("user_id", session.user.id)
      .maybeSingle();
    if (jobError || !job) {
      return NextResponse.json({ error: "Publish job not found." }, { status: 404 });
    }
    const { data: targets, error: targetsError } = await supabase
      .from("publish_targets")
      .select("id,platform,status,scheduled_at,external_id,external_url,error,updated_at")
      .eq("job_id", jobId)
      .order("updated_at", { ascending: true });
    if (targetsError) throw new Error(`Could not load publish targets. (${targetsError.message})`);
    return NextResponse.json({
      id: job.id,
      status: job.status,
      dryRun: isDryRun(job.common),
      createdAt: job.created_at,
      targets: (targets ?? []).map((target) => ({
        id: target.id,
        platform: target.platform,
        status: target.status,
        scheduledAt: target.scheduled_at,
        externalId: target.external_id,
        externalUrl: target.external_url,
        error: parseError(target.error),
        updatedAt: target.updated_at,
        reconnectUrl: parseError(target.error)?.reconnect
          ? target.platform === "youtube"
            ? "/api/connect/google"
            : target.platform === "tiktok"
              ? "/api/connect/tiktok"
              : "/api/connect/facebook"
          : null,
      })),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({
      error: error instanceof Error ? error.message : "Could not load this publish job.",
    }, { status: 503 });
  }
}

function isDryRun(common: unknown) {
  return Boolean(common) &&
    typeof common === "object" &&
    (common as Record<string, unknown>).dryRun === true;
}
