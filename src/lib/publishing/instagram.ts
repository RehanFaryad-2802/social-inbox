import type { AccountContext } from "@/lib/platforms/types";
import type { PublishMediaFile } from "@/lib/publish-media";
import { PublishingError, readProviderError } from "@/lib/publishing/errors";

const graphVersion = process.env.META_GRAPH_VERSION || "v23.0";
const graphBase = `https://graph.facebook.com/${graphVersion}`;
const containerPrefix = "ig-container:";

type GraphRecord = Record<string, unknown>;

type InstagramSettings = {
  caption: string;
  coverFrame: "opening" | "middle" | "last";
  altText: string;
};

function isRecord(value: unknown): value is GraphRecord {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isDailyPublishingLimit(code: number | null, subcode: number | null, message: string) {
  const lower = message.toLowerCase();
  return subcode === 2207042 ||
    code === 4 ||
    code === 9 ||
    code === 17 ||
    lower.includes("publishing limit") ||
    lower.includes("daily limit") ||
    lower.includes("maximum number of posts");
}

async function graphRequest(
  url: string,
  init: RequestInit,
  secrets: string[],
  context?: { externalId?: string; externalUrl?: string },
): Promise<GraphRecord> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, cache: "no-store" });
  } catch {
    throw new PublishingError(
      "Instagram could not be reached. Try again shortly.",
      "The Instagram Graph API request failed before a response was received.",
      false,
      context?.externalId,
      context?.externalUrl,
    );
  }
  const body = await response.text();
  let payload: unknown;
  try {
    payload = body ? JSON.parse(body) : {};
  } catch {
    payload = {};
  }
  if (!response.ok || !isRecord(payload) || payload.error) {
    const error = await readProviderError(new Response(body, { status: response.status }), secrets);
    const providerError = isRecord(payload) && isRecord(payload.error) ? payload.error : {};
    const code = typeof providerError.code === "number" ? providerError.code : null;
    const subcode = typeof providerError.error_subcode === "number" ? providerError.error_subcode : null;
    const message = typeof providerError.message === "string" ? providerError.message : error.message;
    const dailyLimit = isDailyPublishingLimit(code, subcode, message);
    const reconnect = code === 190 || code === 10 || code === 200 || response.status === 401;
    throw new PublishingError(
      dailyLimit
        ? "Instagram's daily publishing limit has been reached. Try again after the 24-hour window refreshes."
        : reconnect
          ? "Reconnect Facebook to allow Instagram publishing."
          : "Instagram couldn't publish this post.",
      error.details,
      reconnect,
      context?.externalId,
      context?.externalUrl,
      code === 190 || response.status === 401,
    );
  }
  return payload;
}

async function graphPost(
  path: string,
  accessToken: string,
  values: Record<string, string>,
  secrets: string[],
  context?: { externalId?: string; externalUrl?: string },
) {
  return graphRequest(`${graphBase}/${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(values),
  }, [...secrets, accessToken], context);
}

async function getInstagramAccount(account: AccountContext) {
  const instagramId = account.metadata.instagramAccountId;
  if (typeof instagramId !== "string" || !instagramId) {
    throw new PublishingError(
      "Reconnect Facebook and link an Instagram professional account to a Page.",
      "The saved Instagram connection does not include a linked professional account.",
      true,
    );
  }
  const pages = await graphRequest(`${graphBase}/me/accounts?fields=id,access_token,tasks,instagram_business_account{id,username}`, {
    headers: { Authorization: `Bearer ${account.accessToken}` },
  }, [account.accessToken]);
  const pageList = Array.isArray(pages.data) ? pages.data : [];
  const page = pageList.find((candidate) =>
    isRecord(candidate) &&
    isRecord(candidate.instagram_business_account) &&
    candidate.instagram_business_account.id === instagramId,
  );
  if (!isRecord(page) || typeof page.access_token !== "string") {
    throw new PublishingError(
      "Reconnect Facebook and link an Instagram professional account to a Page.",
      "The linked Instagram professional account is not available through this Facebook account.",
      true,
    );
  }
  const tasks = Array.isArray(page.tasks) ? page.tasks : [];
  if (!tasks.some((task) =>
    task === "CREATE_CONTENT" || task === "MANAGE" || task === "PROFILE_PLUS_CREATE_CONTENT",
  )) {
    throw new PublishingError(
      "Reconnect Facebook and grant Instagram publishing access to the linked Page.",
      "The Facebook Page does not grant the CREATE_CONTENT task.",
      true,
    );
  }
  return { instagramId, pageToken: page.access_token };
}

async function assertDailyLimit(instagramId: string, userToken: string, secrets: string[]) {
  const url = `${graphBase}/${encodeURIComponent(instagramId)}/content_publishing_limit?fields=quota_usage,config`;
  const response = await graphRequest(url, {
    headers: { Authorization: `Bearer ${userToken}` },
  }, [...secrets, userToken]);
  const entries = Array.isArray(response.data) ? response.data : [];
  const usage = entries[0];
  if (!isRecord(usage) || typeof usage.quota_usage !== "number" || !isRecord(usage.config)) {
    throw new PublishingError(
      "Instagram's publishing limit could not be checked. Try again shortly.",
      "The content_publishing_limit response omitted quota_usage or config.",
    );
  }
  const total = usage.config.quota_total;
  if (typeof total === "number" && usage.quota_usage >= total) {
    throw new PublishingError(
      "Instagram's daily publishing limit has been reached. Try again after the 24-hour window refreshes.",
      `The Instagram account has used ${usage.quota_usage} of ${total} publishing slots in the current 24-hour window.`,
    );
  }
}

async function createContainer(
  instagramId: string,
  pageToken: string,
  values: Record<string, string>,
  secrets: string[],
) {
  const result = await graphPost(
    `${encodeURIComponent(instagramId)}/media`,
    pageToken,
    values,
    secrets,
  );
  if (typeof result.id !== "string") {
    throw new PublishingError("Instagram did not return a media container.", "The /media response did not contain a container id.");
  }
  return result.id;
}

async function waitForContainer(
  containerId: string,
  pageToken: string,
  secrets: string[],
  onProcessing: () => Promise<void>,
  externalUrl?: string,
) {
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    const url = `${graphBase}/${encodeURIComponent(containerId)}?fields=status_code,status`;
    const result = await graphRequest(url, {
      headers: { Authorization: `Bearer ${pageToken}` },
    }, [...secrets, pageToken], {
      externalId: `${containerPrefix}${containerId}`,
      externalUrl,
    });
    const statusCode = typeof result.status_code === "string" ? result.status_code : "";
    if (statusCode === "FINISHED") return;
    if (statusCode === "ERROR" || statusCode === "EXPIRED") {
      throw new PublishingError(
        "Instagram could not finish processing this media.",
        `Instagram container status: ${statusCode}${typeof result.status === "string" ? ` (${result.status})` : ""}.`,
        false,
        `${containerPrefix}${containerId}`,
        externalUrl,
      );
    }
    await onProcessing();
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
  throw new PublishingError(
    "Instagram is still processing this media. Retry to check its status.",
    "The Instagram media container did not reach FINISHED within three minutes.",
    false,
    `${containerPrefix}${containerId}`,
    externalUrl,
  );
}

function reelCoverOffset(frame: InstagramSettings["coverFrame"], duration: number | null) {
  if (frame === "opening" || duration === null || !Number.isFinite(duration)) return 0;
  const durationMs = Math.max(0, Math.floor(duration * 1000));
  return frame === "middle" ? Math.floor(durationMs / 2) : Math.max(0, durationMs - 1000);
}

export async function publishInstagramPost(input: {
  account: AccountContext;
  settings: InstagramSettings;
  media: PublishMediaFile[];
  mediaUrls: string[];
  existingExternalId?: string | null;
  onProcessing: () => Promise<void>;
  onContainer: (containerId: string) => Promise<void>;
}) {
  const { instagramId, pageToken } = await getInstagramAccount(input.account);
  const secrets = [input.account.accessToken, pageToken, ...input.mediaUrls];
  await assertDailyLimit(instagramId, input.account.accessToken, secrets);

  const media = input.media.filter((item) => item.role === "media");
  const existingContainerId = input.existingExternalId?.startsWith(containerPrefix)
    ? input.existingExternalId.slice(containerPrefix.length)
    : "";
  let containerId = existingContainerId;

  if (!containerId && media.length > 1) {
    const children: string[] = [];
    for (const [index, item] of media.entries()) {
      if (item.type !== "image") {
        throw new PublishingError("Instagram carousels can contain photos only in this post.", "Reels are not supported as carousel items.");
      }
      const mediaIndex = input.media.indexOf(item);
      const childValues: Record<string, string> = {
        image_url: input.mediaUrls[mediaIndex] ?? "",
        is_carousel_item: "true",
      };
      if (input.settings.altText) childValues.alt_text = input.settings.altText;
      const childId = await createContainer(instagramId, pageToken, childValues, secrets);
      children.push(childId);
      await waitForContainer(childId, pageToken, secrets, input.onProcessing);
      if (index === media.length - 1) await input.onProcessing();
    }
    containerId = await createContainer(instagramId, pageToken, {
      media_type: "CAROUSEL",
      children: children.join(","),
      caption: input.settings.caption,
    }, secrets);
    await input.onContainer(containerId);
  } else if (!containerId) {
    const item = media[0];
    if (!item) throw new PublishingError("Instagram publishing requires a photo or Reel.", "No media file was attached.");
    const mediaIndex = input.media.indexOf(item);
    const values: Record<string, string> = item.type === "video"
      ? {
          media_type: "REELS",
          video_url: input.mediaUrls[mediaIndex] ?? "",
          caption: input.settings.caption,
          thumb_offset: String(reelCoverOffset(input.settings.coverFrame, item.duration)),
        }
      : {
          image_url: input.mediaUrls[mediaIndex] ?? "",
          caption: input.settings.caption,
          ...(input.settings.altText ? { alt_text: input.settings.altText } : {}),
        };
    containerId = await createContainer(instagramId, pageToken, values, secrets);
    await input.onContainer(containerId);
  }

  await waitForContainer(containerId, pageToken, secrets, input.onProcessing);
  const publishResult = await graphPost(
    `${encodeURIComponent(instagramId)}/media_publish`,
    pageToken,
    { creation_id: containerId },
    secrets,
    { externalId: `${containerPrefix}${containerId}` },
  );
  if (typeof publishResult.id !== "string") {
    throw new PublishingError(
      "Instagram did not return a published media ID.",
      "The media_publish response did not contain an id.",
      false,
      `${containerPrefix}${containerId}`,
    );
  }

  let externalUrl: string | null = null;
  try {
    const permalink = await graphRequest(`${graphBase}/${encodeURIComponent(publishResult.id)}?fields=permalink`, {
      headers: { Authorization: `Bearer ${pageToken}` },
    }, secrets);
    if (typeof permalink.permalink === "string") externalUrl = permalink.permalink;
  } catch {
    // Publishing has succeeded; the permalink is optional.
  }
  return { externalId: publishResult.id, externalUrl };
}
