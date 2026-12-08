import type {
  AccountContext,
  InboxMessage,
  InboxReply,
  PlatformAdapter,
  SocialPostsPage,
} from "@/lib/platforms/types";
import {
  getGoogleAccessToken,
  GoogleReconnectRequiredError,
} from "@/lib/google-token";

type YoutubeCommentSnippet = {
  authorDisplayName?: string;
  authorProfileImageUrl?: string;
  authorChannelId?: { value?: string };
  textDisplay?: string;
  textOriginal?: string;
  publishedAt?: string;
};

type YoutubeComment = {
  id: string;
  snippet?: {
    authorDisplayName?: string;
    authorProfileImageUrl?: string;
    authorChannelId?: { value?: string };
    textDisplay?: string;
    textOriginal?: string;
    publishedAt?: string;
  };
};

type YoutubeCommentThread = {
  id: string;
  snippet?: {
    totalReplyCount?: number;
    topLevelComment?: YoutubeComment;
  };
  replies?: { comments?: YoutubeComment[] };
};

function mapReply(comment: YoutubeComment, channelId: string): InboxReply {
  const snippet = comment.snippet ?? {};
  return {
    id: comment.id,
    senderName: snippet.authorDisplayName || "YouTube user",
    senderPhoto: snippet.authorProfileImageUrl || "",
    text: (snippet.textDisplay || snippet.textOriginal || "").replace(/<[^>]*>/g, ""),
    time: snippet.publishedAt || "",
    isMe: snippet.authorChannelId?.value === channelId,
  };
}

async function youtubeRequest(
  url: string,
  context: AccountContext,
  init: RequestInit = {},
) {
  const send = async (accessToken: string) => {
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${accessToken}`);
    return fetch(url, { ...init, headers, cache: "no-store" });
  };

  let response = await send(await getGoogleAccessToken(context));
  if (response.status === 401) {
    response = await send(await getGoogleAccessToken(context, true));
    if (response.status === 401) throw new GoogleReconnectRequiredError("google");
  }
  return response;
}

async function youtubeGet(path: string, context: AccountContext) {
  const response = await youtubeRequest(
    `https://www.googleapis.com/youtube/v3/${path}`,
    context,
  );
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error?.message || "YouTube returned an account error.");
  }
  return data;
}

export const youtube: PlatformAdapter = {
  connect() {
    return "/api/connect/google";
  },

  async fetchMessages(context: AccountContext): Promise<InboxMessage[]> {
    const channel = await youtubeGet(
      "channels?part=contentDetails,snippet&mine=true",
      context,
    );
    const channelId = channel.items?.[0]?.id || "";
    const uploadsId =
      channel.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
    if (!uploadsId) return [];

    const playlist = await youtubeGet(
      `playlistItems?part=snippet&playlistId=${encodeURIComponent(uploadsId)}&maxResults=25`,
      context,
    );

    const messages: InboxMessage[] = [];
    for (const item of playlist.items ?? []) {
      const videoId = item.snippet?.resourceId?.videoId;
      if (!videoId) continue;

      let comments: { items?: YoutubeCommentThread[] };
      try {
        comments = await youtubeGet(
          `commentThreads?part=snippet,replies&videoId=${encodeURIComponent(videoId)}&maxResults=100&order=time`,
          context,
        );
      } catch (error) {
        if (
          error instanceof Error &&
          error.message.toLowerCase().includes("has disabled comments")
        ) {
          continue;
        }
        throw error;
      }

      for (const thread of comments.items ?? []) {
        const topLevelComment = thread.snippet?.topLevelComment;
        const comment = topLevelComment?.snippet;
        if (!comment || !topLevelComment) continue;
        const videoLink = `https://www.youtube.com/watch?v=${videoId}`;
        let replies = (thread.replies?.comments ?? []).map((reply) =>
          mapReply(reply, channelId),
        );

        if ((thread.snippet?.totalReplyCount ?? 0) > replies.length) {
          const allReplies: YoutubeComment[] = [];
          let pageToken: string | undefined;
          do {
            const query = new URLSearchParams({
              part: "snippet",
              parentId: topLevelComment.id,
              maxResults: "100",
            });
            if (pageToken) query.set("pageToken", pageToken);
            const replyPage = await youtubeGet(
              `comments?${query.toString()}`,
              context,
            );
            allReplies.push(...(replyPage.items ?? []));
            pageToken = replyPage.nextPageToken;
          } while (pageToken);
          replies = allReplies.map((reply) => mapReply(reply, channelId));
        }

        messages.push({
          id: thread.id,
            postId: videoId,
          platform: "youtube",
          type: "comment",
          senderName: comment.authorDisplayName || "YouTube user",
          senderPhoto: comment.authorProfileImageUrl || "",
          text: comment.textDisplay?.replace(/<[^>]*>/g, "") || "",
          time: comment.publishedAt || "",
          link: videoLink,
          replies,
          replyTarget: { kind: "youtube-comment", id: topLevelComment.id },
        });
      }
    }
    return messages;
  },

  async fetchPosts(context, cursor): Promise<SocialPostsPage> {
    const channel = await youtubeGet(
      "channels?part=contentDetails&mine=true",
      context,
    );
    const uploadsId =
      channel.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
    if (!uploadsId) return { posts: [] };

    const query = new URLSearchParams({
      part: "snippet,contentDetails",
      playlistId: uploadsId,
      maxResults: "25",
    });
    if (cursor) query.set("pageToken", cursor);
    const playlist = await youtubeGet(`playlistItems?${query.toString()}`, context);
    const videoIds = (playlist.items ?? [])
      .map((item: { snippet?: { resourceId?: { videoId?: string } } }) => item.snippet?.resourceId?.videoId)
      .filter((id: string | undefined): id is string => Boolean(id));

    const videos = videoIds.length
      ? await youtubeGet(
          `videos?part=snippet,statistics&id=${videoIds.map(encodeURIComponent).join(",")}`,
          context,
        )
      : { items: [] };
    type VideoDetails = {
      id: string;
      snippet?: {
        title?: string;
        description?: string;
        publishedAt?: string;
        thumbnails?: Record<string, { url?: string }>;
      };
      statistics?: { likeCount?: string; commentCount?: string; viewCount?: string };
    };
    const videoItems = (videos.items ?? []) as VideoDetails[];
    const videosById = new Map(
      videoItems.map((video) => [video.id, video]),
    );

    const posts = videoIds.map((videoId: string) => {
      const video = videosById.get(videoId);
      const snippet = video?.snippet;
      const thumbnails = snippet?.thumbnails ?? {};
      const likeCount = Number(video?.statistics?.likeCount);
      const commentCount = Number(video?.statistics?.commentCount);
      const viewCount = Number(video?.statistics?.viewCount);
      return {
        id: videoId,
        platform: "youtube" as const,
        caption: [snippet?.title, snippet?.description].filter(Boolean).join("\n"),
        publishedAt: snippet?.publishedAt || "",
        permalink: `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`,
        mediaType: "video" as const,
        videoId,
        thumbnailUrl:
          thumbnails.maxres?.url ||
          thumbnails.high?.url ||
          thumbnails.medium?.url ||
          thumbnails.default?.url,
        likeCount: Number.isFinite(likeCount) ? likeCount : undefined,
        commentCount: Number.isFinite(commentCount) ? commentCount : undefined,
        viewCount: Number.isFinite(viewCount) ? viewCount : undefined,
      };
    });
    return { posts, nextCursor: playlist.nextPageToken };
  },

  async reply(context: AccountContext, message: InboxMessage, text: string): Promise<InboxReply> {
    if (message.replyTarget?.kind !== "youtube-comment") {
      throw new Error("This YouTube message cannot be replied to.");
    }

    const response = await youtubeRequest(
      "https://www.googleapis.com/youtube/v3/comments?part=snippet",
      context,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          snippet: {
            parentId: message.replyTarget.id,
            textOriginal: text,
          },
        }),
      },
    );
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error?.message || "YouTube could not send the reply.");
    }
    const replySnippet = data.snippet as YoutubeCommentSnippet | undefined;
    return {
      id: data.id || `local-${Date.now()}`,
      senderName: replySnippet?.authorDisplayName || "You",
      senderPhoto: replySnippet?.authorProfileImageUrl || "",
      text,
      time: replySnippet?.publishedAt || new Date().toISOString(),
      isMe: true,
    };
  },

  async performCommentAction(context, message, action) {
    if (message.type !== "comment" || message.replyTarget?.kind !== "youtube-comment") {
      throw new Error("This YouTube item is not a comment.");
    }
    if (action === "like") {
      throw new Error("YouTube does not provide a comment-like action in this API.");
    }

    const url = action === "delete"
      ? "https://www.googleapis.com/youtube/v3/comments"
      : "https://www.googleapis.com/youtube/v3/comments/setModerationStatus";
    const query = new URLSearchParams(
      action === "delete"
        ? { id: message.replyTarget.id }
        : { id: message.replyTarget.id, moderationStatus: "heldForReview" },
    );
    const response = await youtubeRequest(`${url}?${query.toString()}`, context, {
      method: action === "delete" ? "DELETE" : "POST",
    });
    const result = response.status === 204 ? null : await response.json();
    if (!response.ok) {
      throw new Error(result?.error?.message || `YouTube could not ${action} the comment.`);
    }
  },
};

export async function fetchYoutubeAccountAnalytics(context: AccountContext) {
  const result = await youtubeGet("channels?part=snippet,statistics&mine=true", context);
  const channel = result.items?.[0];
  if (!channel) throw new Error("YouTube did not return a channel for this account.");

  const statistics = channel.statistics ?? {};
  return {
    accountName: typeof channel.snippet?.title === "string" ? channel.snippet.title : "YouTube",
    audienceCount:
      statistics.hiddenSubscriberCount === true
        ? null
        : readCount(statistics.subscriberCount),
    audienceLabel: "Subscribers" as const,
    lifetimeViews: readCount(statistics.viewCount),
    publishedContentCount: readCount(statistics.videoCount),
  };
}

function readCount(value: unknown) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const count = Number(value);
  return Number.isFinite(count) && count >= 0 ? count : null;
}
