import { randomUUID } from "node:crypto";
import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { getAccounts } from "@/lib/platforms/accounts";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { publishMediaBucket, type PublishMediaFile } from "@/lib/publish-media";
import { uploadLimits } from "@/lib/upload/limits";
import { createPlatforms, type CreatePlatform } from "@/lib/upload/platforms";

const platforms: CreatePlatform[] = ["youtube", "facebook", "instagram", "tiktok"];
const googleUploadScope = "https://www.googleapis.com/auth/youtube.upload";
const facebookPublishScopes = ["pages_manage_posts", "pages_read_engagement"];
const instagramPublishScopes = ["instagram_basic", "instagram_content_publish", "pages_read_engagement"];
const tiktokPublishScope = "video.publish";
const maximumScheduleLeadMs = 30 * 24 * 60 * 60 * 1000;

type UploadMetadata = {
  path: string;
  width: number | null;
  height: number | null;
  duration: number | null;
};

type PublishRequest = {
  common: { title: string; description: string; tags: string[] };
  uploads: UploadMetadata[];
  targets: Array<{ platform: CreatePlatform; settings: Record<string, unknown> }>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function parseRequest(value: unknown): PublishRequest | null {
  if (!isRecord(value) || !isRecord(value.common)) return null;
  const { common } = value;
  if (
    typeof common.title !== "string" ||
    common.title.length > 5000 ||
    typeof common.description !== "string" ||
    common.description.length > 10000 ||
    !Array.isArray(common.tags) ||
    common.tags.length > 50 ||
    !common.tags.every((tag) => typeof tag === "string" && tag.length <= 200) ||
    !Array.isArray(value.uploads) ||
    value.uploads.length > uploadLimits.images + 1 ||
    !Array.isArray(value.targets) ||
    value.targets.length < 1 ||
    value.targets.length > platforms.length
  ) return null;

  const uploads: UploadMetadata[] = [];
  for (const upload of value.uploads) {
    if (
      !isRecord(upload) ||
      typeof upload.path !== "string" ||
      upload.path.length > 500 ||
      (upload.width !== null && typeof upload.width !== "number") ||
      (upload.height !== null && typeof upload.height !== "number") ||
      (upload.duration !== null && typeof upload.duration !== "number")
    ) return null;
    uploads.push({
      path: upload.path,
      width: upload.width as number | null,
      height: upload.height as number | null,
      duration: upload.duration as number | null,
    });
  }
  if (new Set(uploads.map((upload) => upload.path)).size !== uploads.length) return null;

  const targets: PublishRequest["targets"] = [];
  for (const target of value.targets) {
    if (
      !isRecord(target) ||
      typeof target.platform !== "string" ||
      !platforms.includes(target.platform as CreatePlatform) ||
      !isRecord(target.settings)
    ) return null;
    targets.push({
      platform: target.platform as CreatePlatform,
      settings: target.settings,
    });
  }
  if (new Set(targets.map((target) => target.platform)).size !== targets.length) return null;
  return {
    common: {
      title: common.title,
      description: common.description,
      tags: common.tags as string[],
    },
    uploads,
    targets,
  };
}

function mediaTypeFor(media: PublishMediaFile[]) {
  if (media.some((item) => item.type === "video" && item.role === "media")) return "video";
  return media.some((item) => item.role === "media") ? "images" : "text";
}

function parseScheduledAt(
  value: unknown,
  platform: CreatePlatform,
): { scheduledAt: string | null; error?: string } {
  if (value === undefined || value === null || value === "") return { scheduledAt: null };
  if (typeof value !== "string") return { scheduledAt: null, error: "Choose a valid scheduled time." };
  const timestamp = Date.parse(value);
  const minimumLeadMs = platform === "facebook" ? 10 * 60_000 : 5 * 60_000;
  const minimumLeadMinutes = platform === "facebook" ? 10 : 5;
  if (!Number.isFinite(timestamp) || timestamp <= Date.now() + minimumLeadMs) {
    return {
      scheduledAt: null,
      error: `Scheduled posts must be at least ${minimumLeadMinutes} minutes in the future.`,
    };
  }
  if (timestamp > Date.now() + maximumScheduleLeadMs) {
    return { scheduledAt: null, error: "Posts can only be scheduled up to 30 days ahead." };
  }
  return { scheduledAt: new Date(timestamp).toISOString() };
}

function validateMedia(media: PublishMediaFile[]) {
  const sourceMedia = media.filter((item) => item.role === "media");
  const videos = sourceMedia.filter((item) => item.type === "video");
  const images = sourceMedia.filter((item) => item.type === "image");
  const thumbnails = media.filter((item) => item.role === "thumbnail");
  if (videos.length > 1 || (videos.length > 0 && images.length > 0) || images.length > uploadLimits.images || thumbnails.length > 1) {
    return "Choose one video, up to five images, and at most one thumbnail.";
  }
  if (videos.length && videos[0]!.size > uploadLimits.videoBytes) return "The video exceeds the upload size limit.";
  if (thumbnails.length && videos.length === 0) return "A thumbnail can only be uploaded with a video.";
  return "";
}

function validateYoutubeSettings(settings: Record<string, unknown>, media: PublishMediaFile[]) {
  const title = settings.title;
  const description = settings.description;
  const tags = settings.tags;
  if (
    typeof title !== "string" ||
    !title.trim() ||
    title.length > 100 ||
    typeof description !== "string" ||
    description.length > 5000 ||
    !Array.isArray(tags) ||
    tags.length > 50 ||
    !tags.every((tag) => typeof tag === "string" && tag.length <= 100) ||
    typeof settings.category !== "string" ||
    !/^\d{1,3}$/.test(settings.category) ||
    !["public", "unlisted", "private"].includes(String(settings.visibility)) ||
    typeof settings.madeForKids !== "boolean" ||
    (settings.playlist !== undefined && (
      typeof settings.playlist !== "string" ||
      settings.playlist.length > 100 ||
      (settings.playlist !== "" && !/^[A-Za-z0-9_-]+$/.test(settings.playlist))
    ))
  ) return "Review the YouTube title, description, tags, category, visibility, and audience setting.";
  const totalTagLength = tags.reduce((total, tag) => total + tag.length + (total ? 1 : 0), 0);
  if (totalTagLength > 500) return "YouTube tags exceed the 500-character limit.";
  if (!media.some((item) => item.role === "media" && item.type === "video")) {
    return "YouTube publishing requires a video.";
  }
  const thumbnail = media.find((item) => item.role === "thumbnail");
  const maxThumbnailSize = settings.category === "30"
    ? createPlatforms.youtube.limits.movieThumbnailBytes ?? 0
    : createPlatforms.youtube.limits.thumbnailBytes ?? 0;
  if (thumbnail && thumbnail.size > maxThumbnailSize) {
    return `The YouTube thumbnail must be no larger than ${maxThumbnailSize / (1024 * 1024)} MB for this category.`;
  }
  return "";
}

function validateFacebookSettings(settings: Record<string, unknown>, media: PublishMediaFile[]) {
  if (typeof settings.pageId !== "string" || !settings.pageId || settings.pageId.length > 100) {
    return "Choose a Facebook Page.";
  }
  if (
    typeof settings.message !== "string" ||
    settings.message.length > (createPlatforms.facebook.limits.description ?? 0)
  ) {
    return "Review the Facebook post text.";
  }
  if (
    typeof settings.videoTitle !== "string" ||
    settings.videoTitle.length > (createPlatforms.facebook.limits.videoTitle ?? 0)
  ) {
    return "Review the Facebook video title.";
  }
  const photos = media.filter((item) => item.role === "media" && item.type === "image");
  if (photos.some((photo) =>
    !["image/jpeg", "image/png"].includes(photo.contentType) ||
    photo.size > (createPlatforms.facebook.limits.photoBytes ?? 0),
  )) {
    return "Facebook Page photos must be JPEG or PNG and no larger than 10 MB each.";
  }
  return "";
}

function validateInstagramSettings(settings: Record<string, unknown>, media: PublishMediaFile[]) {
  const caption = settings.caption;
  const altText = settings.altText;
  if (
    typeof caption !== "string" ||
    caption.length > (createPlatforms.instagram.limits.caption ?? 0) ||
    typeof altText !== "string" ||
    altText.length > (createPlatforms.instagram.limits.altText ?? 0) ||
    !["", "opening", "middle", "last"].includes(String(settings.coverFrame))
  ) {
    return "Review the Instagram caption, cover frame, and alt text.";
  }
  const hashtags = caption.match(/#[\p{L}\p{N}_]+/gu) ?? [];
  if (hashtags.length > (createPlatforms.instagram.limits.hashtags ?? 0)) {
    return "Instagram allows up to 30 hashtags.";
  }
  const sourceMedia = media.filter((item) => item.role === "media");
  const videos = sourceMedia.filter((item) => item.type === "video");
  const photos = sourceMedia.filter((item) => item.type === "image");
  if (videos.length === 1 && sourceMedia.length === 1) {
    const video = videos[0]!;
    if (
      video.size > (createPlatforms.instagram.limits.videoBytes ?? 0) ||
      video.duration === null ||
      video.duration < (createPlatforms.instagram.limits.minimumVideoSeconds ?? 0) ||
      video.duration > (createPlatforms.instagram.limits.maximumVideoSeconds ?? 0)
    ) return "Instagram Reels must be 3 seconds to 15 minutes long and no larger than 300 MB.";
    return "";
  }
  if (
    photos.length === 0 ||
    photos.length !== sourceMedia.length ||
    photos.length > (createPlatforms.instagram.limits.photoCount ?? 0)
  ) return "Instagram publishing requires one photo, a photo carousel, or one Reel.";
  if (photos.some((photo) => {
    const ratio = photo.width && photo.height ? photo.width / photo.height : null;
    return photo.contentType !== "image/jpeg" ||
      photo.size > (createPlatforms.instagram.limits.photoBytes ?? 0) ||
      ratio === null ||
      ratio < 0.8 ||
      ratio > 1.91;
  })) {
    return "Instagram photos must be JPEG, 8 MB or smaller, and have a 4:5 to 1.91:1 aspect ratio.";
  }
  return "";
}

function validateTikTokSettings(settings: Record<string, unknown>, media: PublishMediaFile[]) {
  const sourceMedia = media.filter((item) => item.role === "media");
  const videos = sourceMedia.filter((item) => item.type === "video");
  const photos = sourceMedia.filter((item) => item.type === "image");
  const privacyLevel = settings.privacyLevel;
  if (
    typeof settings.caption !== "string" ||
    settings.caption.length > (videos.length ? createPlatforms.tiktok.limits.caption ?? 0 : createPlatforms.tiktok.limits.photoDescription ?? 0) ||
    typeof settings.photoTitle !== "string" ||
    settings.photoTitle.length > (createPlatforms.tiktok.limits.photoTitle ?? 0) ||
    !["PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS", "FOLLOWER_OF_CREATOR", "SELF_ONLY"].includes(String(privacyLevel)) ||
    typeof settings.allowComments !== "boolean" ||
    typeof settings.allowDuet !== "boolean" ||
    typeof settings.allowStitch !== "boolean" ||
    typeof settings.brandContent !== "boolean" ||
    typeof settings.ownBrandContent !== "boolean" ||
    settings.consent !== true
  ) return "Review TikTok's caption, privacy, disclosure, and required consent.";

  if (videos.length === 1 && sourceMedia.length === 1) {
    const video = videos[0]!;
    if (video.size > (createPlatforms.tiktok.limits.videoBytes ?? 0)) {
      return "TikTok videos may not exceed 4 GB.";
    }
    if (!video.duration || !Number.isFinite(video.duration)) {
      return "TikTok needs the video duration to validate this post.";
    }
    return "";
  }
  if (
    photos.length === 0 ||
    photos.length !== sourceMedia.length ||
    photos.length > (createPlatforms.tiktok.limits.photoCount ?? 0)
  ) return "TikTok photo posts require up to 35 photos or one video.";
  if (photos.some((photo) => {
    const longEdge = photo.width !== null && photo.height !== null
      ? Math.max(photo.width, photo.height)
      : null;
    return !["image/jpeg", "image/webp"].includes(photo.contentType) ||
      photo.size > (createPlatforms.tiktok.limits.photoBytes ?? 0) ||
      longEdge === null ||
      longEdge > (createPlatforms.tiktok.limits.imageMaxLongEdge ?? 0);
  })) return "TikTok photos must be JPEG or WebP, 20 MB or smaller, and no larger than 1080p.";
  return "";
}

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > 64 * 1024) {
    return NextResponse.json({ error: "The publish request is too large." }, { status: 413 });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "The publish request was invalid." }, { status: 400 });
  }
  const input = parseRequest(payload);
  if (!input) {
    return NextResponse.json({ error: "Check the post information, media, and selected platforms." }, { status: 400 });
  }

  try {
    const supabase = getSupabaseAdmin();
    const { data: userSettings, error: settingsError } = await supabase
      .from("social_inbox_settings")
      .select("publish_dry_run")
      .eq("user_id", session.user.id)
      .maybeSingle();
    if (settingsError) {
      return NextResponse.json({
        error: "Publishing settings are unavailable. Apply supabase/publish_jobs.sql first.",
        details: settingsError.message,
      }, { status: 503 });
    }
    const dryRun = userSettings?.publish_dry_run === true;
    const accountPlatforms = new Map<CreatePlatform, "google" | "facebook" | "instagram" | "tiktok">([
      ["youtube", "google"],
      ["facebook", "facebook"],
      ["instagram", "instagram"],
      ["tiktok", "tiktok"],
    ]);
    const platformAccounts = new Map<CreatePlatform, Awaited<ReturnType<typeof getAccounts>>[number]>();
    for (const target of input.targets) {
      const provider = accountPlatforms.get(target.platform);
      if (!provider) continue;
      const accounts = await getAccounts(session.user.id, provider);
      const account = accounts[0];
      if (!account?.accessToken) {
        return NextResponse.json({ error: `Connect ${target.platform} before publishing.` }, { status: 400 });
      }
      platformAccounts.set(target.platform, account);
      if (!dryRun && target.platform === "youtube" && !account.scopes.includes(googleUploadScope)) {
        return NextResponse.json({
          error: "Reconnect Google to allow uploads.",
          reconnectUrl: "/api/connect/google",
        }, { status: 403 });
      }
      if (!dryRun && target.platform === "facebook" &&
        facebookPublishScopes.some((scope) => !account.scopes.includes(scope))) {
        return NextResponse.json({
          error: "Reconnect Facebook to allow posting.",
          reconnectUrl: "/api/connect/facebook",
        }, { status: 403 });
      }
      if (!dryRun && target.platform === "instagram" &&
        instagramPublishScopes.some((scope) => !account.scopes.includes(scope))) {
        return NextResponse.json({
          error: "Reconnect Facebook to allow Instagram publishing.",
          reconnectUrl: "/api/connect/facebook",
        }, { status: 403 });
      }
      if (!dryRun && target.platform === "tiktok" && !account.scopes.includes(tiktokPublishScope)) {
        return NextResponse.json({
          error: "Reconnect TikTok and grant the video.publish permission.",
          reconnectUrl: "/api/connect/tiktok",
        }, { status: 403 });
      }
    }

    const paths = input.uploads.map((upload) => upload.path);
    const { data: uploadRows, error: uploadError } = paths.length > 0
      ? await supabase
        .from("publish_media_uploads")
        .select("id,storage_path,content_type,file_name,byte_size,file_role,job_id")
        .eq("user_id", session.user.id)
        .is("job_id", null)
        .in("storage_path", paths)
      : { data: [], error: null };
    if (uploadError) {
      return NextResponse.json({ error: "Could not verify uploaded media. Apply supabase/publish_jobs.sql first." }, { status: 503 });
    }
    if ((uploadRows ?? []).length !== paths.length) {
      return NextResponse.json({ error: "One or more uploaded files are unavailable. Upload the media again." }, { status: 400 });
    }

    const rowByPath = new Map((uploadRows ?? []).map((row) => [row.storage_path as string, row]));
    const media: PublishMediaFile[] = [];
    for (const upload of input.uploads) {
      const row = rowByPath.get(upload.path);
      if (!row || !upload.path.startsWith(`${session.user.id}/`)) {
        return NextResponse.json({ error: "The uploaded media does not belong to this account." }, { status: 403 });
      }
      const { data: info, error: infoError } = await supabase.storage
        .from(publishMediaBucket)
        .info(row.storage_path);
      if (infoError || !info) {
        return NextResponse.json({ error: "An uploaded file could not be found in private storage." }, { status: 400 });
      }
      if (info.size !== row.byte_size || (info.contentType && info.contentType !== row.content_type)) {
        return NextResponse.json({ error: "An uploaded file does not match its signed upload details." }, { status: 400 });
      }
      media.push({
        storagePath: row.storage_path,
        fileName: row.file_name,
        contentType: row.content_type,
        size: row.byte_size,
        role: row.file_role,
        type: row.content_type.startsWith("video/") ? "video" : "image",
        width: upload.width,
        height: upload.height,
        duration: upload.duration,
      });
    }

    const mediaError = validateMedia(media);
    if (mediaError) return NextResponse.json({ error: mediaError }, { status: 400 });
    const mediaType = mediaTypeFor(media);
    const scheduledAtByPlatform = new Map<CreatePlatform, string | null>();
    for (const target of input.targets) {
      const validation = target.platform === "youtube"
        ? validateYoutubeSettings(target.settings, media)
        : target.platform === "facebook"
          ? validateFacebookSettings(target.settings, media)
          : target.platform === "instagram"
            ? validateInstagramSettings(target.settings, media)
            : validateTikTokSettings(target.settings, media);
      if (validation) return NextResponse.json({ error: validation }, { status: 400 });
      if (!dryRun && target.platform === "youtube" && mediaType !== "video") {
        return NextResponse.json({ error: "YouTube publishing requires a video." }, { status: 400 });
      }
      const schedule = parseScheduledAt(target.settings.scheduledAt, target.platform);
      if (schedule.error) return NextResponse.json({ error: schedule.error }, { status: 400 });
      scheduledAtByPlatform.set(target.platform, schedule.scheduledAt);
    }

    const jobId = randomUUID();
    const storedTargets = input.targets.map((target) => {
      const scheduledAt = scheduledAtByPlatform.get(target.platform);
      const platformSchedulesPosts = target.platform === "youtube" || target.platform === "facebook";
      return {
        job_id: jobId,
        platform: target.platform,
        account_id: target.platform === "facebook"
          ? String(target.settings.pageId)
          : platformAccounts.get(target.platform)?.providerAccountId ?? session.user.id,
        settings: { ...target.settings, dryRun },
        scheduled_at: scheduledAt,
        status: scheduledAt && !platformSchedulesPosts ? "scheduled" : "waiting",
      };
    });
    const { error: jobError } = await supabase.from("publish_jobs").insert({
      id: jobId,
      user_id: session.user.id,
      status: "waiting",
      common: { ...input.common, dryRun, mediaType },
      media,
    });
    if (jobError) {
      return NextResponse.json({ error: `Could not create the publish job. (${jobError.message})` }, { status: 503 });
    }

    if (paths.length > 0) {
      const latestSchedule = Math.max(
        0,
        ...Array.from(scheduledAtByPlatform.values())
          .filter((scheduledAt): scheduledAt is string => scheduledAt !== null)
          .map((scheduledAt) => Date.parse(scheduledAt)),
      );
      const uploadExpiry = latestSchedule
        ? new Date(latestSchedule + 24 * 60 * 60 * 1000).toISOString()
        : undefined;
      const { data: claimedUploads, error: claimError } = await supabase
        .from("publish_media_uploads")
        .update({
          job_id: jobId,
          ...(uploadExpiry ? { expires_at: uploadExpiry } : {}),
        })
        .eq("user_id", session.user.id)
        .is("job_id", null)
        .in("storage_path", paths)
        .select("storage_path");
      if (claimError || (claimedUploads ?? []).length !== paths.length) {
        await supabase.from("publish_jobs").delete().eq("id", jobId);
        return NextResponse.json({ error: "One or more media files have already been assigned to a job. Upload them again." }, { status: 409 });
      }
    }

    const { data: insertedTargets, error: targetError } = await supabase
      .from("publish_targets")
      .insert(storedTargets)
      .select("id,platform,status,scheduled_at");
    if (targetError || !insertedTargets) {
      await supabase.from("publish_jobs").delete().eq("id", jobId);
      const details = targetError?.message || "No targets were returned.";
      const errorMessage = /scheduled_at/i.test(details) && /schema cache/i.test(details)
        ? `The publishing database needs an update. Run supabase/migrations/2026120801_publish_target_scheduled_at.sql in the Supabase SQL editor, then try again. Details: ${details}`
        : `Could not create publish targets. (${details})`;
      return NextResponse.json({ error: errorMessage }, { status: 503 });
    }

    return NextResponse.json({
      jobId,
      dryRun,
      targets: insertedTargets,
    }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({
      error: error instanceof Error ? error.message : "Could not create this publish job.",
    }, { status: 503 });
  }
}
