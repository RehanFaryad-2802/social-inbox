import type { AccountContext } from "@/lib/platforms/types";
import type { PublishMediaFile } from "@/lib/publish-media";
import { getTikTokAccessToken, TikTokReconnectRequiredError } from "@/lib/tiktok-token";
import { PublishingError } from "@/lib/publishing/errors";

const apiBase = "https://open.tiktokapis.com/v2";
const unauditedClientCode = "unaudited_client_can_only_post_to_private_accounts";

type TikTokRecord = Record<string, unknown>;
type TikTokPrivacy = "PUBLIC_TO_EVERYONE" | "MUTUAL_FOLLOW_FRIENDS" | "FOLLOWER_OF_CREATOR" | "SELF_ONLY";

type TikTokSettings = {
  caption: string;
  photoTitle: string;
  privacyLevel: TikTokPrivacy;
  allowComments: boolean;
  allowDuet: boolean;
  allowStitch: boolean;
  brandContent: boolean;
  ownBrandContent: boolean;
  consent: boolean;
};

type CreatorInfo = {
  username: string;
  privacyLevelOptions: TikTokPrivacy[];
  commentDisabled: boolean;
  duetDisabled: boolean;
  stitchDisabled: boolean;
  maxVideoPostDurationSeconds: number | null;
};

type PublishStatus = {
  status: string;
  failReason: string;
  publicPostId?: string;
};

class TikTokResponseError extends PublishingError {
  constructor(
    readonly code: string,
    message: string,
    status: number,
    logId?: string,
    externalId?: string,
  ) {
    const lower = code.toLowerCase();
    const reconnect = lower === "access_token_invalid" ||
      lower === "scope_not_authorized" ||
      status === 401;
    const dailyLimit = lower === "spam_risk_too_many_posts";
    const urlOwnership = lower === "url_ownership_unverified";
    super(
      dailyLimit
        ? "TikTok's daily post limit has been reached. Try again after the 24-hour window refreshes."
        : urlOwnership
          ? "Verify your media URL domain in the TikTok developer portal before posting."
          : reconnect
            ? "Reconnect TikTok to allow direct posting."
            : message || "TikTok couldn't publish this post.",
      JSON.stringify({
        httpStatus: status,
        code,
        message,
        ...(logId ? { logId } : {}),
      }),
      reconnect,
      externalId,
      undefined,
      lower === "access_token_invalid" || status === 401,
    );
    this.name = "TikTokResponseError";
  }
}

function isRecord(value: unknown): value is TikTokRecord {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isPrivacyLevel(value: unknown): value is TikTokPrivacy {
  return value === "PUBLIC_TO_EVERYONE" ||
    value === "MUTUAL_FOLLOW_FRIENDS" ||
    value === "FOLLOWER_OF_CREATOR" ||
    value === "SELF_ONLY";
}

async function postTikTok<T>(
  path: string,
  accessToken: string,
  body: Record<string, unknown>,
  externalId?: string,
) {
  let response: Response;
  try {
    response = await fetch(`${apiBase}${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json; charset=UTF-8",
      },
      body: JSON.stringify(body),
      cache: "no-store",
    });
  } catch {
    throw new PublishingError(
      "TikTok could not be reached. Try again shortly.",
      "The Content Posting API request failed before a response was received.",
      false,
      externalId,
    );
  }
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new PublishingError(
      `TikTok returned invalid JSON (HTTP ${response.status}).`,
      "The Content Posting API response was not valid JSON.",
      false,
      externalId,
    );
  }
  const error = isRecord(payload) && isRecord(payload.error) ? payload.error : {};
  const code = typeof error.code === "string" ? error.code : "";
  if (!response.ok || (code && code !== "ok")) {
    throw new TikTokResponseError(
      code,
      typeof error.message === "string" ? error.message : `TikTok returned HTTP ${response.status}.`,
      response.status,
      typeof error.log_id === "string" ? error.log_id : undefined,
      externalId,
    );
  }
  if (!isRecord(payload) || !isRecord(payload.data)) {
    throw new PublishingError(
      "TikTok returned an incomplete publishing response.",
      "The Content Posting API response omitted data.",
      false,
      externalId,
    );
  }
  return payload.data as T;
}

async function queryCreatorInfo(accessToken: string): Promise<CreatorInfo> {
  const result = await postTikTok<{
    creator_username?: unknown;
    privacy_level_options?: unknown;
    comment_disabled?: unknown;
    duet_disabled?: unknown;
    stitch_disabled?: unknown;
    max_video_post_duration_sec?: unknown;
  }>("/post/publish/creator_info/query/", accessToken, {});
  const privacyLevelOptions = Array.isArray(result.privacy_level_options)
    ? result.privacy_level_options.filter(isPrivacyLevel)
    : [];
  if (privacyLevelOptions.length === 0) {
    throw new PublishingError(
      "TikTok did not return any available privacy options.",
      "The creator_info/query response omitted privacy_level_options.",
    );
  }
  if (typeof result.creator_username !== "string" || !result.creator_username) {
    throw new PublishingError(
      "TikTok did not return the connected creator's username.",
      "The creator_info/query response omitted creator_username.",
    );
  }
  const maxDuration = result.max_video_post_duration_sec;
  return {
    username: result.creator_username,
    privacyLevelOptions,
    commentDisabled: result.comment_disabled === true,
    duetDisabled: result.duet_disabled === true,
    stitchDisabled: result.stitch_disabled === true,
    maxVideoPostDurationSeconds: typeof maxDuration === "number" && Number.isFinite(maxDuration)
      ? maxDuration
      : null,
  };
}

async function fetchPublishStatus(accessToken: string, publishId: string): Promise<PublishStatus> {
  const result = await postTikTok<{
    status?: unknown;
    fail_reason?: unknown;
    publicaly_available_post_id?: unknown;
  }>("/post/publish/status/fetch/", accessToken, { publish_id: publishId }, publishId);
  const status = typeof result.status === "string" ? result.status : "";
  const failReason = typeof result.fail_reason === "string" ? result.fail_reason : "";
  const publicIds = Array.isArray(result.publicaly_available_post_id)
    ? result.publicaly_available_post_id
    : [];
  const publicPostId = publicIds.length > 0 && publicIds[0] !== null && publicIds[0] !== undefined
    ? String(publicIds[0])
    : undefined;
  if (!status) {
    throw new PublishingError(
      "TikTok returned no publish status.",
      "The status/fetch response omitted data.status.",
      false,
      publishId,
    );
  }
  return { status, failReason, publicPostId };
}

function statusFailureMessage(failReason: string) {
  if (failReason === "spam_risk_too_many_posts") {
    return "TikTok's daily post limit has been reached. Try again after the 24-hour window refreshes.";
  }
  if (failReason === "url_ownership_unverified") {
    return "Verify your media URL domain in the TikTok developer portal before posting.";
  }
  if (failReason === "duration_check_failed") {
    return "This video exceeds TikTok's duration limit for the connected creator.";
  }
  if (failReason === "photo_pull_failed" || failReason === "video_pull_failed") {
    return "TikTok could not download the media. Check the verified media URL and try again.";
  }
  if (failReason === "auth_removed") {
    return "Reconnect TikTok to allow direct posting.";
  }
  return "TikTok could not finish processing this post.";
}

function publicPostUrl(username: string, postId: string) {
  return `https://www.tiktok.com/@${encodeURIComponent(username)}/video/${encodeURIComponent(postId)}`;
}

function privateResult(
  publishId: string,
  message: string,
) {
  return {
    externalId: publishId,
    externalUrl: null,
    status: "published_privately" as const,
    message,
  };
}

async function completeStatus(
  input: {
    publishId: string;
    accessToken: string;
    privacyLevel: TikTokPrivacy;
    username: string;
    forcedPrivate: boolean;
  },
  onProcessing: () => Promise<void>,
) {
  await onProcessing();
  const deadline = Date.now() + 240_000;
  let lastStatus = "";
  while (Date.now() < deadline) {
    const status = await fetchPublishStatus(input.accessToken, input.publishId);
    lastStatus = status.status;
    if (status.status === "FAILED") {
      throw new PublishingError(
        statusFailureMessage(status.failReason),
        `TikTok publish status failed${status.failReason ? `: ${status.failReason}` : "."}`,
        status.failReason === "auth_removed",
        input.publishId,
        undefined,
        status.failReason === "auth_removed",
      );
    }
    if (status.status === "PUBLISH_COMPLETE") {
      if (input.forcedPrivate) {
        return privateResult(
          input.publishId,
          "TikTok only allows private posts until the app is audited. Saved as Only me.",
        );
      }
      if (input.privacyLevel === "SELF_ONLY") {
        return privateResult(input.publishId, "Published privately. Saved as Only me.");
      }
      if (input.privacyLevel !== "PUBLIC_TO_EVERYONE") {
        return privateResult(input.publishId, "Published to the selected private audience.");
      }
      if (status.publicPostId) {
        return {
          externalId: input.publishId,
          externalUrl: publicPostUrl(input.username, status.publicPostId),
          status: "published" as const,
        };
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
  if (lastStatus === "PUBLISH_COMPLETE" && input.privacyLevel === "PUBLIC_TO_EVERYONE") {
    return privateResult(
      input.publishId,
      "TikTok only allows private posts until the app is audited. Saved as Only me.",
    );
  }
  throw new PublishingError(
    "TikTok is still processing this post. Retry to check its status.",
    `TikTok status polling timed out${lastStatus ? ` in state ${lastStatus}` : ""}.`,
    false,
    input.publishId,
  );
}

async function initializePost(input: {
  accessToken: string;
  settings: TikTokSettings;
  creator: CreatorInfo;
  media: PublishMediaFile[];
  mediaUrls: string[];
  privacyLevel: TikTokPrivacy;
  onPublishId: (publishId: string) => Promise<void>;
}) {
  const isVideo = input.media.some((item) => item.role === "media" && item.type === "video");
  if (isVideo) {
    const index = input.media.findIndex((item) => item.role === "media" && item.type === "video");
    const video = input.media[index];
    if (!video || !input.mediaUrls[index]) {
      throw new PublishingError("The TikTok video file is missing.", "No video file URL was attached.");
    }
    const durationLimit = input.creator.maxVideoPostDurationSeconds;
    if (
      video.duration === null ||
      !Number.isFinite(video.duration) ||
      (durationLimit !== null && video.duration > durationLimit)
    ) {
      throw new PublishingError(
        "This video exceeds TikTok's duration limit for the connected creator.",
        `Video duration: ${video.duration ?? "unknown"} seconds; creator limit: ${durationLimit ?? "unavailable"} seconds.`,
      );
    }
    const postInfo: TikTokRecord = {
      title: input.settings.caption,
      privacy_level: input.privacyLevel,
      disable_comment: input.creator.commentDisabled || !input.settings.allowComments,
      disable_duet: input.creator.duetDisabled || !input.settings.allowDuet,
      disable_stitch: input.creator.stitchDisabled || !input.settings.allowStitch,
      brand_content_toggle: input.settings.brandContent,
      brand_organic_toggle: input.settings.ownBrandContent,
    };
    const response = await postTikTok<{ publish_id?: unknown }>(
      "/post/publish/video/init/",
      input.accessToken,
      {
        post_info: postInfo,
        source_info: {
          source: "PULL_FROM_URL",
          video_url: input.mediaUrls[index],
        },
      },
    );
    if (typeof response.publish_id !== "string") {
      throw new PublishingError("TikTok did not return a publish ID.", "The video/init response omitted data.publish_id.");
    }
    await input.onPublishId(response.publish_id);
    return response.publish_id;
  }

  const photos = input.media.filter((item) => item.role === "media" && item.type === "image");
  const photoUrls = photos.map((photo) => {
    const index = input.media.indexOf(photo);
    return input.mediaUrls[index] ?? "";
  });
  if (photos.length === 0 || photoUrls.some((url) => !url)) {
    throw new PublishingError("TikTok photo posts require photos.", "No photo media URLs were attached.");
  }
  const response = await postTikTok<{ publish_id?: unknown }>(
    "/post/publish/content/init/",
    input.accessToken,
    {
      media_type: "PHOTO",
      post_mode: "DIRECT_POST",
      post_info: {
        title: input.settings.photoTitle,
        description: input.settings.caption,
        privacy_level: input.privacyLevel,
        disable_comment: input.creator.commentDisabled || !input.settings.allowComments,
        brand_content_toggle: input.settings.brandContent,
        brand_organic_toggle: input.settings.ownBrandContent,
      },
      source_info: {
        source: "PULL_FROM_URL",
        photo_images: photoUrls,
        photo_cover_index: 0,
      },
    },
  );
  if (typeof response.publish_id !== "string") {
    throw new PublishingError("TikTok did not return a publish ID.", "The content/init response omitted data.publish_id.");
  }
  await input.onPublishId(response.publish_id);
  return response.publish_id;
}

export async function publishTikTokPost(input: {
  account: AccountContext;
  settings: TikTokSettings;
  media: PublishMediaFile[];
  mediaUrls: string[];
  existingPublishId?: string | null;
  onProcessing: () => Promise<void>;
  onPublishId: (publishId: string) => Promise<void>;
}) {
  if (!input.settings.consent) {
    throw new PublishingError(
      "Confirm that you have the rights to publish this content.",
      "The TikTok posting consent was not recorded.",
    );
  }
  let accessToken: string;
  try {
    accessToken = await getTikTokAccessToken(input.account);
  } catch (error) {
    if (error instanceof TikTokReconnectRequiredError) {
      throw new PublishingError(error.message, "TikTok access expired or needs renewed consent.", true, undefined, undefined, true);
    }
    throw error;
  }

  const creator = await queryCreatorInfo(accessToken);
  if (!creator.privacyLevelOptions.includes(input.settings.privacyLevel)) {
    throw new PublishingError(
      "TikTok's privacy options changed. Choose an available privacy setting and try again.",
      `The selected privacy level ${input.settings.privacyLevel} was not returned by creator_info/query.`,
    );
  }
  const mediaFiles = input.media.filter((item) => item.role === "media");
  if (mediaFiles.some((item) => item.type === "video") && mediaFiles.length !== 1) {
    throw new PublishingError("TikTok video posts require one video.", "The job contains an incompatible media combination.");
  }

  let publishId = input.existingPublishId || "";
  let forcedPrivate = false;
  if (publishId) {
    try {
      const currentStatus = await fetchPublishStatus(accessToken, publishId);
      if (currentStatus.status === "PUBLISH_COMPLETE") {
        return completeStatus({
          publishId,
          accessToken,
          privacyLevel: input.settings.privacyLevel,
          username: typeof input.account.metadata.accountName === "string"
            ? input.account.metadata.accountName
            : input.account.providerAccountId,
          forcedPrivate,
        }, input.onProcessing);
      }
      if (currentStatus.status !== "FAILED") {
        return completeStatus({
          publishId,
          accessToken,
          privacyLevel: input.settings.privacyLevel,
          username: typeof input.account.metadata.accountName === "string"
            ? input.account.metadata.accountName
            : input.account.providerAccountId,
          forcedPrivate,
        }, input.onProcessing);
      }
    } catch (error) {
      if (!(error instanceof TikTokResponseError) || error.code !== "invalid_publish_id") throw error;
    }
  }

  const creatorUsername = creator.username;
  let requestedPrivacy = input.settings.privacyLevel;
  try {
    publishId = await initializePost({
      accessToken,
      settings: input.settings,
      creator,
      media: input.media,
      mediaUrls: input.mediaUrls,
      privacyLevel: requestedPrivacy,
      onPublishId: input.onPublishId,
    });
  } catch (error) {
    if (!(error instanceof TikTokResponseError) || error.code !== unauditedClientCode) throw error;
    requestedPrivacy = "SELF_ONLY";
    forcedPrivate = true;
    publishId = await initializePost({
      accessToken,
      settings: input.settings,
      creator,
      media: input.media,
      mediaUrls: input.mediaUrls,
      privacyLevel: requestedPrivacy,
      onPublishId: input.onPublishId,
    });
  }
  return completeStatus({
    publishId,
    accessToken,
    privacyLevel: requestedPrivacy,
    username: creatorUsername,
    forcedPrivate,
  }, input.onProcessing);
}
