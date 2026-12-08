import type { AccountContext } from "@/lib/platforms/types";
import type { PublishMediaFile } from "@/lib/publish-media";
import { PublishingError, readProviderError } from "@/lib/publishing/errors";

const graphVersion = process.env.META_GRAPH_VERSION || "v23.0";
const graphBase = `https://graph.facebook.com/${graphVersion}`;

type FacebookSettings = {
  pageId: string;
  message: string;
  videoTitle: string;
  scheduledAt?: string | null;
};

type GraphRecord = Record<string, unknown>;

function isRecord(value: unknown): value is GraphRecord {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function getExternalUrl(id: string) {
  return `https://www.facebook.com/${encodeURIComponent(id)}`;
}

function scheduleFields(scheduledAt?: string | null): Record<string, string> {
  if (!scheduledAt) return {};
  return {
    published: "false",
    scheduled_publish_time: String(Math.floor(Date.parse(scheduledAt) / 1000)),
  };
}

async function graphRequest(
  url: string,
  init: RequestInit,
  secrets: string[],
): Promise<GraphRecord> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, cache: "no-store" });
  } catch {
    throw new PublishingError("Facebook could not be reached. Try again shortly.", "The Graph API request failed before a response was received.");
  }
  const body = await response.text();
  let payload: unknown;
  try {
    payload = body ? JSON.parse(body) : {};
  } catch {
    payload = {};
  }
  if (!response.ok || !isRecord(payload) || payload.error) {
    const error = await readProviderError(
      new Response(body, { status: response.status }),
      secrets,
    );
    const nestedError = isRecord(payload) && isRecord(payload.error) ? payload.error : {};
    const code = typeof nestedError.code === "number" ? nestedError.code : null;
    const reconnect = code === 190 || code === 10 || code === 200 || response.status === 401;
    throw new PublishingError(
      reconnect
        ? "Reconnect Facebook to allow posting."
        : "Facebook couldn't publish this post.",
      error.details,
      reconnect,
      undefined,
      undefined,
      code === 190 || response.status === 401,
    );
  }
  return payload;
}

async function postForm(
  path: string,
  values: Record<string, string>,
  accessToken: string,
  secrets: string[],
) {
  const body = new URLSearchParams(values);
  return graphRequest(`${graphBase}/${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  }, [...secrets, accessToken]);
}

async function getPageAccessToken(
  account: AccountContext,
  pageId: string,
) {
  const url = new URL(`${graphBase}/me/accounts`);
  url.searchParams.set("fields", "id,access_token,tasks");
  const payload = await graphRequest(url.toString(), {
    headers: { Authorization: `Bearer ${account.accessToken}` },
  }, [account.accessToken]);
  const pages = Array.isArray(payload.data) ? payload.data : [];
  const page = pages.find((candidate) =>
    isRecord(candidate) && candidate.id === pageId,
  );
  if (!isRecord(page) || typeof page.access_token !== "string") {
    throw new PublishingError(
      "Reconnect Facebook to allow posting.",
      "The selected Page is unavailable to the connected Facebook account.",
      true,
    );
  }
  const tasks = Array.isArray(page.tasks) ? page.tasks : [];
  if (!tasks.some((task) =>
    task === "CREATE_CONTENT" || task === "MANAGE" || task === "PROFILE_PLUS_CREATE_CONTENT",
  )) {
    throw new PublishingError(
      "Reconnect Facebook to allow posting.",
      "The selected Page does not grant the CREATE_CONTENT task.",
      true,
    );
  }
  return page.access_token;
}

async function waitForVideo(
  videoId: string,
  pageId: string,
  pageToken: string,
  secrets: string[],
  onProcessing: () => Promise<void>,
) {
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    await onProcessing();
    const url = new URL(`${graphBase}/${encodeURIComponent(videoId)}`);
    url.searchParams.set("fields", "status,permalink_url");
    let result: GraphRecord;
    try {
      result = await graphRequest(url.toString(), {
        headers: { Authorization: `Bearer ${pageToken}` },
      }, [...secrets, pageToken]);
    } catch (error) {
      if (error instanceof PublishingError) {
        throw new PublishingError(
          error.message,
          error.details,
          error.reconnect,
          videoId,
          `https://www.facebook.com/${encodeURIComponent(pageId)}/videos/${encodeURIComponent(videoId)}`,
          error.tokenExpired,
        );
      }
      throw error;
    }
    const status = isRecord(result.status) ? result.status : {};
    const videoStatus = typeof status.video_status === "string"
      ? status.video_status.toLowerCase()
      : "";
    if (videoStatus === "ready" || videoStatus === "published") {
      return typeof result.permalink_url === "string"
        ? result.permalink_url
        : `https://www.facebook.com/${encodeURIComponent(pageId)}/videos/${encodeURIComponent(videoId)}`;
    }
    if (videoStatus === "scheduled") {
      return typeof result.permalink_url === "string"
        ? result.permalink_url
        : `https://www.facebook.com/${encodeURIComponent(pageId)}/videos/${encodeURIComponent(videoId)}`;
    }
    if (videoStatus === "error" || videoStatus === "expired") {
      throw new PublishingError(
        "Facebook couldn't finish processing the video.",
        `Facebook video status: ${videoStatus}.`,
        false,
        videoId,
        `https://www.facebook.com/${encodeURIComponent(pageId)}/videos/${encodeURIComponent(videoId)}`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
  throw new PublishingError(
    "Facebook is still processing the video. Retry to check its status.",
    "The video did not reach a ready status within two minutes.",
    false,
    videoId,
    `https://www.facebook.com/${encodeURIComponent(pageId)}/videos/${encodeURIComponent(videoId)}`,
  );
}

export async function publishFacebookPage(input: {
  account: AccountContext;
  settings: FacebookSettings;
  media: PublishMediaFile[];
  mediaUrls: string[];
  existingExternalId?: string | null;
  onProcessing: () => Promise<void>;
}) {
  const pageToken = await getPageAccessToken(input.account, input.settings.pageId);
  const secrets = [input.account.accessToken, pageToken, ...input.mediaUrls];
  const media = input.media.filter((item) => item.role === "media");
  if (media.some((item) => item.type === "video")) {
    const video = media.find((item) => item.type === "video");
    if (!video) throw new PublishingError("The Facebook video file is missing.", "No video file was attached.");
    const videoIndex = input.media.indexOf(video);
    let videoId = input.existingExternalId || "";
    if (!videoId) {
      const result = await postForm(
        `${encodeURIComponent(input.settings.pageId)}/videos`,
        {
          file_url: input.mediaUrls[videoIndex] ?? "",
          description: input.settings.message,
          ...(input.settings.videoTitle ? { title: input.settings.videoTitle } : {}),
          ...scheduleFields(input.settings.scheduledAt),
        },
        pageToken,
        secrets,
      );
      if (typeof result.id !== "string") {
        throw new PublishingError("Facebook did not return a video ID.", "The Page video response did not contain an id.");
      }
      videoId = result.id;
    }
    const externalUrl = await waitForVideo(
      videoId,
      input.settings.pageId,
      pageToken,
      secrets,
      input.onProcessing,
    );
    return {
      externalId: videoId,
      externalUrl,
      ...(input.settings.scheduledAt ? { status: "scheduled" as const } : {}),
    };
  }

  if (media.length === 0) {
    const result = await postForm(
      `${encodeURIComponent(input.settings.pageId)}/feed`,
      { message: input.settings.message, ...scheduleFields(input.settings.scheduledAt) },
      pageToken,
      secrets,
    );
    if (typeof result.id !== "string") {
      throw new PublishingError("Facebook did not return a post ID.", "The Page feed response did not contain an id.");
    }
    return {
      externalId: result.id,
      externalUrl: getExternalUrl(result.id),
      ...(input.settings.scheduledAt ? { status: "scheduled" as const } : {}),
    };
  }

  const photoIds: string[] = [];
  for (const photo of media) {
    if (!photo.contentType.startsWith("image/jpeg") && !photo.contentType.startsWith("image/png")) {
      throw new PublishingError("Facebook Page photos must be JPEG or PNG.", "This photo format is not supported by the Page Photos API.");
    }
    if (photo.size > 10 * 1024 * 1024) {
      throw new PublishingError("Facebook Page photos must be 10 MB or smaller.", "The Page Photos API limits each image to 10 MB.");
    }
    const mediaIndex = input.media.indexOf(photo);
    const response = await postForm(
      `${encodeURIComponent(input.settings.pageId)}/photos`,
      {
        url: input.mediaUrls[mediaIndex] ?? "",
        ...(media.length === 1 && !input.settings.scheduledAt
          ? { published: "true" }
          : { published: "false" }),
        ...(media.length === 1 ? scheduleFields(input.settings.scheduledAt) : {}),
        ...(media.length === 1 ? { message: input.settings.message } : {}),
      },
      pageToken,
      secrets,
    );
    const photoId = typeof response.id === "string" ? response.id : "";
    if (!photoId) {
      throw new PublishingError("Facebook did not return a photo ID.", "The Page photos response did not contain an id.");
    }
    if (media.length === 1) {
      const postId = typeof response.post_id === "string" ? response.post_id : photoId;
      return {
        externalId: postId,
        externalUrl: getExternalUrl(postId),
        ...(input.settings.scheduledAt ? { status: "scheduled" as const } : {}),
      };
    }
    photoIds.push(photoId);
  }

  const attachedMedia: Record<string, string>[] = photoIds.map((photoId) => ({
    media_fbid: photoId,
  }));
  const fields: Record<string, string> = {
    message: input.settings.message,
    ...scheduleFields(input.settings.scheduledAt),
  };
  attachedMedia.forEach((item, index) => {
    fields[`attached_media[${index}]`] = JSON.stringify(item);
  });
  const album = await postForm(
    `${encodeURIComponent(input.settings.pageId)}/feed`,
    fields,
    pageToken,
    secrets,
  );
  if (typeof album.id !== "string") {
    throw new PublishingError("Facebook did not return a carousel post ID.", "The Page feed response did not contain an id.");
  }
  return {
    externalId: album.id,
    externalUrl: getExternalUrl(album.id),
    ...(input.settings.scheduledAt ? { status: "scheduled" as const } : {}),
  };
}
