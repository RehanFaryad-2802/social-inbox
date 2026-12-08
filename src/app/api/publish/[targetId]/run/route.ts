import { randomUUID } from "node:crypto";
import { after, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getAccounts } from "@/lib/platforms/accounts";
import { GoogleReconnectRequiredError } from "@/lib/google-token";
import { markConnectedAccountExpired } from "@/lib/connected-accounts";
import { createJobMediaUrl, refreshPublishJobStatus, type PublishMediaFile } from "@/lib/publish-media";
import { PublishingError, sanitizePublishingDetails } from "@/lib/publishing/errors";
import { publishFacebookPage } from "@/lib/publishing/facebook";
import { publishYouTubeVideo } from "@/lib/publishing/youtube";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import type { CreatePlatform } from "@/lib/upload/platforms";

export const maxDuration = 300;

type PublishTarget = {
  id: string;
  job_id: string;
  platform: CreatePlatform;
  account_id: string;
  settings: Record<string, unknown>;
  external_id: string | null;
};

type PublishJob = {
  id: string;
  user_id: string;
  common: { dryRun?: boolean };
  media: PublishMediaFile[];
};

async function setTarget(
  targetId: string,
  values: Record<string, unknown>,
) {
  const { error } = await getSupabaseAdmin()
    .from("publish_targets")
    .update({ ...values, updated_at: new Date().toISOString() })
    .eq("id", targetId);
  if (error) throw new Error(`Could not update publish target status. (${error.message})`);
}

async function runDryAdapter(target: PublishTarget) {
  await new Promise((resolve) => setTimeout(resolve, 1000));
  await setTarget(target.id, { status: "processing" });
  await new Promise((resolve) => setTimeout(resolve, 1000));
  return {
    externalId: `dry-run-${randomUUID()}`,
    externalUrl: null,
  };
}

async function loadTargetAndJob(targetId: string, userId: string) {
  const supabase = getSupabaseAdmin();
  const { data: target, error: targetError } = await supabase
    .from("publish_targets")
    .select("id,job_id,platform,account_id,settings,external_id")
    .eq("id", targetId)
    .maybeSingle();
  if (targetError || !target) throw new Error("Publish target not found.");
  const { data: job, error: jobError } = await supabase
    .from("publish_jobs")
    .select("id,user_id,common,media")
    .eq("id", target.job_id)
    .eq("user_id", userId)
    .maybeSingle();
  if (jobError || !job) throw new Error("Publish job not found.");
  return { supabase, target: target as PublishTarget, job: job as PublishJob };
}

async function executeTarget(targetId: string, userId: string) {
  let target: PublishTarget | undefined;
  let job: PublishJob | undefined;
  let supabase;
  let published = false;
  try {
    const loaded = await loadTargetAndJob(targetId, userId);
    ({ supabase, target, job } = loaded);
    const activeTarget = loaded.target;
    const activeJob = loaded.job;
    const secrets: string[] = [];
    if (activeTarget.settings.dryRun === true) {
      const result = await runDryAdapter(activeTarget);
      await setTarget(activeTarget.id, {
        status: "published",
        external_id: result.externalId,
        external_url: null,
        error: null,
      });
      published = true;
    } else {
      const accountPlatform = activeTarget.platform === "youtube"
        ? "google"
        : activeTarget.platform === "facebook"
          ? "facebook"
          : activeTarget.platform;
      const accounts = await getAccounts(userId, accountPlatform);
      const account = activeTarget.platform === "facebook"
        ? accounts[0]
        : accounts.find((item) => item.providerAccountId === activeTarget.account_id) ?? accounts[0];
      if (!account) {
        throw new PublishingError(
          activeTarget.platform === "youtube"
            ? "Reconnect Google to allow uploads."
            : "Reconnect Facebook to allow posting.",
          "The connected account could not be loaded.",
          true,
        );
      }
      secrets.push(account.accessToken);
      if (activeTarget.platform === "youtube") {
        if (!account.scopes.includes("https://www.googleapis.com/auth/youtube.upload")) {
          throw new PublishingError("Reconnect Google to allow uploads.", "The youtube.upload permission is missing.", true);
        }
      } else if (activeTarget.platform === "facebook") {
        if (
          !account.scopes.includes("pages_manage_posts") ||
          !account.scopes.includes("pages_read_engagement")
        ) {
          throw new PublishingError("Reconnect Facebook to allow posting.", "The required Page publishing permissions are missing.", true);
        }
      } else {
        throw new PublishingError(
          "Real publishing is not yet available for this platform.",
          "Enable Dry run to test non-YouTube and non-Facebook platforms.",
        );
      }

      const mediaUrls: string[] = [];
      for (let index = 0; index < activeJob.media.length; index += 1) {
        const media = activeJob.media[index];
        if (!media) continue;
        const link = await createJobMediaUrl(supabase, userId, activeJob.id, index);
        mediaUrls[index] = link.url;
        secrets.push(link.url);
      }
      await setTarget(activeTarget.id, { status: "uploading" });

      const onProcessing = async () => {
        await setTarget(activeTarget.id, { status: "processing" });
      };
      let result: { externalId: string; externalUrl: string };
      if (activeTarget.platform === "youtube") {
        result = await publishYouTubeVideo({
          account,
          settings: {
            title: String(activeTarget.settings.title ?? ""),
            description: String(activeTarget.settings.description ?? ""),
            tags: Array.isArray(activeTarget.settings.tags)
              ? activeTarget.settings.tags.filter((tag): tag is string => typeof tag === "string")
              : [],
            category: String(activeTarget.settings.category ?? "22"),
            visibility: activeTarget.settings.visibility === "public" || activeTarget.settings.visibility === "unlisted"
              ? activeTarget.settings.visibility
              : "private",
            madeForKids: activeTarget.settings.madeForKids === true,
            playlist: String(activeTarget.settings.playlist ?? ""),
          },
          media: activeJob.media,
          mediaUrls,
          existingVideoId: activeTarget.external_id,
          onProcessing,
        });
      } else {
        result = await publishFacebookPage({
          account,
          settings: {
            pageId: activeTarget.account_id,
            message: String(activeTarget.settings.message ?? ""),
            videoTitle: String(activeTarget.settings.videoTitle ?? ""),
          },
          media: activeJob.media,
          mediaUrls,
          existingExternalId: activeTarget.external_id,
          onProcessing,
        });
      }
      await setTarget(activeTarget.id, {
        status: "published",
        external_id: result.externalId,
        external_url: result.externalUrl,
        error: null,
      });
      published = true;
    }

    await refreshPublishJobStatus(supabase, activeJob.id);
  } catch (error) {
    if (!target || !job) return;
    if (published) {
      console.error("Publishing succeeded, but job status or temporary-media cleanup failed.");
      return;
    }
    const secrets: string[] = [];
    if (target.platform === "youtube" || target.platform === "facebook") {
      try {
        const provider = target.platform === "youtube" ? "google" : "facebook";
        const account = (await getAccounts(userId, provider))[0];
        if (account) secrets.push(account.accessToken);
      } catch {
        // The failure is still stored below; no credential material is included.
      }
    }
    const publishError = error instanceof PublishingError
      ? error
      : new PublishingError(
        error instanceof GoogleReconnectRequiredError
          ? error.message
          : target.platform === "youtube"
            ? "YouTube couldn't publish this video."
            : "Facebook couldn't publish this post.",
        error instanceof Error ? error.message : "The publishing request failed.",
        error instanceof GoogleReconnectRequiredError,
        target.external_id ?? undefined,
        undefined,
        error instanceof GoogleReconnectRequiredError && error.tokenExpired,
      );
    const details = sanitizePublishingDetails(publishError.details, secrets);
    const serializedError = JSON.stringify({
      message: publishError.message,
      details,
      reconnect: publishError.reconnect,
    });
    await setTarget(target.id, {
      status: "failed",
      external_id: publishError.externalId ?? target.external_id,
      external_url: publishError.externalUrl ?? null,
      error: serializedError,
    });
    if (publishError.tokenExpired) {
      try {
        const provider = target.platform === "youtube" ? "google" : "facebook";
        const account = (await getAccounts(userId, provider))[0];
        if (account) {
          await markConnectedAccountExpired({
            userId,
            platform: provider,
            providerAccountId: account.providerAccountId,
            message: publishError.message,
          });
        }
      } catch {
        // Keep the publish failure visible even if the connection status cannot be updated.
      }
    }
    await refreshPublishJobStatus(getSupabaseAdmin(), job.id);
  }
}

export async function POST(
  _request: Request,
  context: { params: Promise<{ targetId: string }> },
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }
  const userId = session.user.id;
  const { targetId } = await context.params;
  const supabase = getSupabaseAdmin();
  const { data: target, error: targetError } = await supabase
    .from("publish_targets")
    .select("id,job_id,status")
    .eq("id", targetId)
    .maybeSingle();
  if (targetError || !target) {
    return NextResponse.json({ error: "Publish target not found." }, { status: 404 });
  }
  const { data: job, error: jobError } = await supabase
    .from("publish_jobs")
    .select("id")
    .eq("id", target.job_id)
    .eq("user_id", userId)
    .maybeSingle();
  if (jobError || !job) {
    return NextResponse.json({ error: "Publish target not found." }, { status: 404 });
  }
  const { data: claimed, error: claimError } = await supabase
    .from("publish_targets")
    .update({ status: "uploading", error: null, updated_at: new Date().toISOString() })
    .eq("id", targetId)
    .in("status", ["waiting", "failed"])
    .select("id")
    .maybeSingle();
  if (claimError) {
    return NextResponse.json({ error: "Could not start this publish target." }, { status: 503 });
  }
  if (!claimed) {
    return NextResponse.json({ accepted: true, status: target.status }, { status: 202 });
  }
  const { error: jobUpdateError } = await supabase
    .from("publish_jobs")
    .update({ status: "running" })
    .eq("id", job.id);
  if (jobUpdateError) {
    await supabase.from("publish_targets").update({ status: "failed" }).eq("id", targetId);
    return NextResponse.json({ error: "Could not update the publish job." }, { status: 503 });
  }

  after(async () => executeTarget(targetId, userId));
  return NextResponse.json({ accepted: true, status: "uploading" }, {
    status: 202,
    headers: { "Cache-Control": "no-store" },
  });
}
