import { GoogleReconnectRequiredError, getGoogleAccessToken } from "@/lib/google-token";
import type { AccountContext } from "@/lib/platforms/types";
import type { PublishMediaFile } from "@/lib/publish-media";
import { PublishingError, readProviderError } from "@/lib/publishing/errors";

type YouTubeSettings = {
  title: string;
  description: string;
  tags: string[];
  category: string;
  visibility: "public" | "unlisted" | "private";
  madeForKids: boolean;
  playlist: string;
  scheduledAt?: string | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function friendlyGoogleError(reason: string, status: number) {
  if (reason.includes("quotaexceeded") || reason.includes("dailylimitexceeded")) {
    return "YouTube's daily upload quota is exhausted. Try again after it resets.";
  }
  if (status === 401 || reason.includes("autherror") || reason.includes("insufficientpermissions")) {
    return "Reconnect Google to allow uploads.";
  }
  return "YouTube couldn't publish this video.";
}

async function assertGoogleResponse(response: Response, accessToken: string, mediaUrl: string) {
  if (response.ok) return;
  const error = await readProviderError(response, [accessToken, mediaUrl]);
  const reconnect = response.status === 401 ||
    error.reason.includes("autherror") ||
    error.reason.includes("insufficientpermissions");
  throw new PublishingError(
    friendlyGoogleError(error.reason, response.status),
    error.details,
    reconnect,
  );
}

async function streamUpload(
  uploadUrl: string,
  media: PublishMediaFile,
  mediaUrl: string,
  accessToken: string,
) {
  const mediaResponse = await fetch(mediaUrl, { cache: "no-store" });
  if (!mediaResponse.ok || !mediaResponse.body) {
    throw new PublishingError(
      "The temporary video file could not be read.",
      `Media server returned HTTP ${mediaResponse.status}.`,
    );
  }
  const response = await fetch(uploadUrl, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": media.contentType,
      "Content-Length": String(media.size),
    },
    body: mediaResponse.body,
    duplex: "half",
    cache: "no-store",
  } as RequestInit & { duplex: "half" });
  await assertGoogleResponse(response, accessToken, mediaUrl);
  const result: unknown = await response.json();
  if (!isRecord(result) || typeof result.id !== "string") {
    throw new PublishingError(
      "YouTube received the video but returned no video ID.",
      "The completed upload response did not contain an id.",
    );
  }
  return result.id;
}

async function setThumbnail(
  accessToken: string,
  videoId: string,
  media: PublishMediaFile,
  mediaUrl: string,
) {
  const mediaResponse = await fetch(mediaUrl, { cache: "no-store" });
  if (!mediaResponse.ok || !mediaResponse.body) {
    throw new PublishingError(
      "The YouTube thumbnail could not be read.",
      `Media server returned HTTP ${mediaResponse.status}.`,
      false,
      videoId,
      `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`,
    );
  }
  const endpoint = new URL("https://www.googleapis.com/upload/youtube/v3/thumbnails/set");
  endpoint.searchParams.set("videoId", videoId);
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": media.contentType,
      "Content-Length": String(media.size),
    },
    body: mediaResponse.body,
    duplex: "half",
    cache: "no-store",
  } as RequestInit & { duplex: "half" });
  if (response.ok) return;
  const error = await readProviderError(response, [accessToken, mediaUrl]);
  throw new PublishingError(
    friendlyGoogleError(error.reason, response.status),
    error.details,
    response.status === 401 || error.reason.includes("insufficientpermissions"),
    videoId,
    `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`,
  );
}

async function addToPlaylist(
  accessToken: string,
  playlistId: string,
  videoId: string,
) {
  const response = await fetch("https://www.googleapis.com/youtube/v3/playlistItems?part=snippet", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      snippet: {
        playlistId,
        resourceId: { kind: "youtube#video", videoId },
      },
    }),
    cache: "no-store",
  });
  if (response.ok) return;
  const error = await readProviderError(response, [accessToken]);
  throw new PublishingError(
    "The video uploaded, but it couldn't be added to the playlist.",
    error.details,
    response.status === 401 || error.reason.includes("insufficientpermissions"),
    videoId,
    `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`,
  );
}

export async function publishYouTubeVideo(input: {
  account: AccountContext;
  settings: YouTubeSettings;
  media: PublishMediaFile[];
  mediaUrls: string[];
  existingVideoId?: string | null;
  onProcessing: () => Promise<void>;
}): Promise<{
  externalId: string;
  externalUrl: string;
  status?: "scheduled";
  message?: string;
  details?: string;
}> {
  const videoIndex = input.media.findIndex((file) => file.role === "media" && file.type === "video");
  if (videoIndex < 0) {
    throw new PublishingError("Choose a video to publish to YouTube.", "No video file was attached to this job.");
  }
  const video = input.media[videoIndex];
  if (!video) throw new PublishingError("The video file is missing.", "No video file was attached to this job.");
  let accessToken: string;
  try {
    accessToken = await getGoogleAccessToken(input.account, false, "google");
  } catch (error) {
    if (error instanceof GoogleReconnectRequiredError) {
      throw new PublishingError(error.message, "Google access expired or needs renewed consent.", true);
    }
    throw error;
  }

  const externalUrl = (videoId: string) =>
    `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
  let videoId = input.existingVideoId || "";
  if (!videoId) {
    const startUrl = new URL("https://www.googleapis.com/upload/youtube/v3/videos");
    startUrl.searchParams.set("uploadType", "resumable");
    startUrl.searchParams.set("part", "snippet,status");
    const startResponse = await fetch(startUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Length": String(video.size),
        "X-Upload-Content-Type": video.contentType,
      },
      body: JSON.stringify({
        snippet: {
          title: input.settings.title,
          description: input.settings.description,
          tags: input.settings.tags,
          categoryId: input.settings.category,
        },
        status: {
          privacyStatus: input.settings.scheduledAt ? "private" : input.settings.visibility,
          selfDeclaredMadeForKids: input.settings.madeForKids,
          ...(input.settings.scheduledAt
            ? { publishAt: new Date(input.settings.scheduledAt).toISOString() }
            : {}),
        },
      }),
      cache: "no-store",
    });
    await assertGoogleResponse(startResponse, accessToken, input.mediaUrls[videoIndex] ?? "");
    const uploadUrl = startResponse.headers.get("location");
    if (!uploadUrl) {
      throw new PublishingError("Google couldn't start the resumable upload.", "No resumable upload location was returned.");
    }
    videoId = await streamUpload(
      uploadUrl,
      video,
      input.mediaUrls[videoIndex] ?? "",
      accessToken,
    );
  }

  await input.onProcessing();
  const thumbnailIndex = input.media.findIndex((file) => file.role === "thumbnail");
  const thumbnail = input.media[thumbnailIndex];
  let thumbnailWarning: { message: string; details: string } | undefined;
  if (thumbnail && input.mediaUrls[thumbnailIndex]) {
    try {
      await setThumbnail(accessToken, videoId, thumbnail, input.mediaUrls[thumbnailIndex] as string);
    } catch (error) {
      thumbnailWarning = {
        message: "Video published, but YouTube rejected the custom thumbnail. Check your channel's thumbnail eligibility in YouTube Studio, or set it there after publishing.",
        details: error instanceof PublishingError
          ? error.details
          : error instanceof Error
            ? error.message
            : "YouTube did not accept the custom thumbnail.",
      };
    }
  }
  if (input.settings.playlist) {
    await addToPlaylist(accessToken, input.settings.playlist, videoId);
  }

  return {
    externalId: videoId,
    externalUrl: externalUrl(videoId),
    ...(input.settings.scheduledAt ? { status: "scheduled" as const } : {}),
    ...thumbnailWarning,
  };
}
