import type {
  InboxMessage,
  PlatformAdapter,
  SocialPost,
} from "@/lib/platforms/types";
import { getTikTokAccessToken } from "@/lib/tiktok-token";

type TikTokVideo = {
  id?: string;
  title?: string;
  cover_image_url?: string;
  share_url?: string;
  embed_link?: string;
  like_count?: number;
  comment_count?: number;
  view_count?: number;
  create_time?: number;
};

type TikTokVideoListResponse = {
  data?: {
    videos?: TikTokVideo[];
    cursor?: number;
    has_more?: boolean;
  };
  error?: {
    code?: string;
    message?: string;
  };
};

function assertTikTokSuccess(response: Response, result: TikTokVideoListResponse) {
  if (!response.ok || (result.error?.code && result.error.code !== "ok")) {
    const code = result.error?.code ? `, ${result.error.code}` : "";
    throw new Error(
      `TikTok video list failed (HTTP ${response.status}${code}): ${
        result.error?.message || "No error message returned."
      }`,
    );
  }
}

function validEmbedUrl(value: string | undefined) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      (url.hostname === "www.tiktok.com" || url.hostname === "tiktok.com")
      ? url.toString()
      : undefined;
  } catch {
    return undefined;
  }
}

export const tiktok: PlatformAdapter = {
  connect() {
    return "/api/connect/tiktok";
  },

  async fetchMessages(): Promise<InboxMessage[]> {
    return [];
  },

  async fetchPosts(context, cursor) {
    const accessToken = await getTikTokAccessToken(context);
    const url = new URL("https://open.tiktokapis.com/v2/video/list/");
    url.searchParams.set(
      "fields",
      "id,title,cover_image_url,share_url,embed_link,like_count,comment_count,view_count,create_time",
    );
    const body: { max_count: number; cursor?: number } = { max_count: 20 };
    if (cursor !== undefined) {
      const parsedCursor = Number(cursor);
      if (!Number.isSafeInteger(parsedCursor) || parsedCursor < 0) {
        throw new Error("The TikTok video cursor is invalid.");
      }
      body.cursor = parsedCursor;
    }

    const response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    let result: TikTokVideoListResponse;
    try {
      result = await response.json() as TikTokVideoListResponse;
    } catch {
      throw new Error(`TikTok video list returned invalid JSON (HTTP ${response.status}).`);
    }
    assertTikTokSuccess(response, result);

    if (!Array.isArray(result.data?.videos)) {
      throw new Error("TikTok video list response omitted data.videos.");
    }
    if (result.data.has_more && typeof result.data.cursor !== "number") {
      throw new Error("TikTok video list response omitted the next cursor.");
    }
    const videos = result.data.videos;
    const posts: SocialPost[] = videos.map((video) => {
      if (
        typeof video.id !== "string" ||
        !video.id ||
        typeof video.create_time !== "number" ||
        !Number.isFinite(video.create_time) ||
        video.create_time < 0 ||
        typeof video.share_url !== "string" ||
        !video.share_url
      ) {
        throw new Error("TikTok returned a video without its required id, create_time, or share_url.");
      }
      const publishedAt = new Date(video.create_time * 1000);
      if (Number.isNaN(publishedAt.getTime())) {
        throw new Error(`TikTok returned an invalid create_time for video ${video.id}.`);
      }
      return {
        id: video.id,
        platform: "tiktok",
        caption: video.title ?? "",
        publishedAt: publishedAt.toISOString(),
        permalink: video.share_url,
        mediaType: "video",
        thumbnailUrl: video.cover_image_url,
        embedUrl: validEmbedUrl(video.embed_link),
        likeCount: video.like_count,
        commentCount: video.comment_count,
        viewCount: video.view_count,
      };
    });
    const nextCursor = result.data?.has_more && result.data.cursor !== undefined
      ? String(result.data.cursor)
      : undefined;
    return { posts, nextCursor };
  },

  async reply() {
    throw new Error("TikTok messaging is not available.");
  },
};
