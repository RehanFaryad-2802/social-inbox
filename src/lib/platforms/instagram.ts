import type {
  AccountContext,
  InboxMessage,
  InboxReply,
  PlatformAdapter,
  SocialPost,
  SocialPostsPage,
} from "@/lib/platforms/types";
import { MetaGraphApiError } from "@/lib/platforms/meta-api-error";

const graphVersion = process.env.META_GRAPH_VERSION || "v23.0";

export class InstagramPageRequiredError extends Error {
  constructor() {
    super(
      "No Instagram professional account is linked to an accessible Facebook Page. Link the account to a Page and grant instagram_basic.",
    );
    this.name = "InstagramPageRequiredError";
  }
}

async function graphGet(
  path: string,
  accessToken: string,
  diagnostic?: { label: string; kind: "conversations" | "messages" },
) {
  const separator = path.includes("?") ? "&" : "?";
  let response: Response;
  try {
    response = await fetch(
      `https://graph.facebook.com/${graphVersion}/${path}${separator}access_token=${encodeURIComponent(accessToken)}`,
      { cache: "no-store" },
    );
  } catch (error) {
    const errorMessage =
      error instanceof Error
        ? error.message.replaceAll(accessToken, "[REDACTED]")
        : "Network request failed.";
    console.error(diagnostic?.label ?? "[instagram:graph] Request failed", {
      status: null,
      error: { message: errorMessage, code: null },
    });
    throw new Error("Could not reach Instagram. Check the server connection and try again.");
  }
  const body = await response.text();
  let data: ReturnType<typeof JSON.parse> = {};
  let parseError: string | null = null;
  try {
    data = body ? JSON.parse(body) : {};
  } catch {
    parseError = `Instagram returned an invalid response (HTTP ${response.status}).`;
  }
  const errorMessage =
    typeof data.error?.message === "string"
      ? data.error.message.replaceAll(accessToken, "[REDACTED]")
      : parseError ?? (response.ok ? null : `Instagram returned HTTP ${response.status}.`);
  if (!response.ok || data.error || parseError) {
    const graphErrorCode =
      typeof data.error?.code === "number" ? data.error.code : null;
    console.error(diagnostic?.label ?? "[instagram:graph] Request failed", {
      status: response.status,
      error: {
        message: errorMessage || "Instagram returned an account error.",
        code: graphErrorCode,
      },
    });
    throw new MetaGraphApiError(
      errorMessage || "Instagram returned an account error.",
      response.status,
      graphErrorCode,
    );
  }
  if (diagnostic) {
    console.info(diagnostic.label, {
      status: response.status,
      error: { message: null, code: null },
      [`${diagnostic.kind}Count`]: Array.isArray(data.data) ? data.data.length : 0,
    });
  }
  return data;
}

export async function hasInstagramProfessionalAccount(context: AccountContext): Promise<boolean> {
  const pages = await graphGet(
    "me/accounts?fields=id,instagram_business_account{id}",
    context.accessToken,
  );
  if (!Array.isArray(pages.data)) {
    throw new MetaGraphApiError("Instagram returned an invalid Pages response.", 502, null);
  }
  return pages.data.some(
    (page: { instagram_business_account?: { id?: string } }) =>
      Boolean(page.instagram_business_account?.id),
  );
}

export async function fetchInstagramAccountAnalytics(context: AccountContext) {
  const pages = await graphGet(
    "me/accounts?fields=id,instagram_business_account{id,username,followers_count}",
    context.accessToken,
  );
  if (!Array.isArray(pages.data)) {
    throw new MetaGraphApiError("Instagram returned an invalid Pages response.", 502, null);
  }
  const accounts = pages.data.flatMap(
    (page: { instagram_business_account?: { id?: unknown; username?: unknown; followers_count?: unknown } }) =>
      page.instagram_business_account?.id
        ? [page.instagram_business_account]
        : [],
  );
  if (accounts.length === 0) throw new InstagramPageRequiredError();
  const followerCounts = accounts
    .map((account: { followers_count?: unknown }) => readCount(account.followers_count))
    .filter((count: number | null): count is number => count !== null);
  return {
    accountName: accounts.map((account: { username?: unknown }) =>
      typeof account.username === "string" ? `@${account.username}` : "",
    ).filter(Boolean).join(", ") || "Instagram",
    audienceCount: followerCounts.length
      ? followerCounts.reduce((total: number, count: number) => total + count, 0)
      : null,
    audienceLabel: "Followers" as const,
  };
}

function readCount(value: unknown) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const count = Number(value);
  return Number.isFinite(count) && count >= 0 ? count : null;
}

async function graphPost(path: string, accessToken: string, body: Record<string, unknown>) {
  const response = await fetch(`https://graph.facebook.com/${graphVersion}/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, access_token: accessToken }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error?.message || "Instagram could not send the reply.");
  return data;
}

export const instagram: PlatformAdapter = {
  connect() {
    return "/api/connect/facebook";
  },

  async fetchMessages(context: AccountContext): Promise<InboxMessage[]> {
    const pages = await graphGet(
      "me/accounts?fields=id,name,access_token,instagram_business_account{id,username}",
      context.accessToken,
    );
    if (!Array.isArray(pages.data)) {
      throw new MetaGraphApiError("Instagram returned an invalid Pages response.", 502, null);
    }
    const messages: InboxMessage[] = [];
    let hasInstagramAccount = false;

    for (const page of pages.data ?? []) {
      const pageToken = page.access_token as string;
      const instagramAccount = page.instagram_business_account;
      if (!instagramAccount?.id) continue;
      hasInstagramAccount = true;

      const media = await graphGet(
        `${instagramAccount.id}/media?fields=id,caption,permalink,comments.limit(100){id,text,timestamp,username,from}`,
        pageToken,
      );

      for (const post of media.data ?? []) {
        for (const comment of post.comments?.data ?? []) {
          const replyData = await graphGet(
            `${comment.id}/replies?fields=id,text,timestamp,username,from&limit=100`,
            pageToken,
          );
          const replies: InboxReply[] = (replyData.data ?? []).map(
            (reply: {
              id: string;
              text?: string;
              timestamp?: string;
              username?: string;
              from?: { id?: string; username?: string };
            }) => ({
              id: reply.id,
              senderName: reply.username || reply.from?.username || "Instagram user",
              senderPhoto: "",
              text: reply.text || "",
              time: reply.timestamp || "",
              isMe:
                reply.from?.id === instagramAccount.id ||
                reply.username === instagramAccount.username,
            }),
          );
          messages.push({
            id: comment.id,
            postId: post.id,
            platform: "instagram",
            type: "comment",
            senderName: comment.username || comment.from?.username || "Instagram user",
            senderPhoto: "",
            text: comment.text || "",
            time: comment.timestamp || "",
            link: post.permalink || `https://www.instagram.com/`,
            replies,
            replyTarget: { kind: "instagram-comment", id: comment.id },
          });
        }
      }
    }

    if (!hasInstagramAccount) {
      throw new InstagramPageRequiredError();
    }

    return messages;
  },

  async fetchPosts(context, cursor): Promise<SocialPostsPage> {
    const pages = await graphGet(
      "me/accounts?fields=id,name,access_token,instagram_business_account{id,username}",
      context.accessToken,
    );
    const cursorByAccount: Record<string, string> = cursor ? JSON.parse(cursor) : {};
    const nextCursorByAccount: Record<string, string> = {};
    const posts: SocialPost[] = [];
    let hasInstagramAccount = false;

    for (const page of pages.data ?? []) {
      const instagramAccount = page.instagram_business_account;
      if (!instagramAccount?.id) continue;
      hasInstagramAccount = true;
      const query = new URLSearchParams({
        fields:
          "id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count,children{id,media_type,media_url,thumbnail_url}",
        limit: "25",
      });
      if (cursorByAccount[instagramAccount.id]) {
        query.set("after", cursorByAccount[instagramAccount.id]);
      }
      const result = await graphGet(
        `${instagramAccount.id}/media?${query.toString()}`,
        page.access_token as string,
      );

      for (const media of result.data ?? []) {
        const carouselItems = (media.children?.data ?? []).map(
          (child: {
            id: string;
            media_type?: string;
            media_url?: string;
            thumbnail_url?: string;
          }) => ({
            id: child.id,
            mediaType: child.media_type === "VIDEO" ? "video" as const : "image" as const,
            mediaUrl: child.media_url,
            thumbnailUrl: child.thumbnail_url || child.media_url,
          }),
        );
        const likeCount = Number(media.like_count);
        const commentCount = Number(media.comments_count);
        posts.push({
          id: media.id,
          platform: "instagram",
          caption: media.caption || "",
          publishedAt: media.timestamp || "",
          permalink: media.permalink || "https://www.instagram.com/",
          mediaType:
            media.media_type === "CAROUSEL_ALBUM"
              ? "carousel"
              : media.media_type === "VIDEO"
                ? "video"
                : "image",
          mediaUrl: media.media_url,
          thumbnailUrl: media.thumbnail_url || media.media_url,
          likeCount: Number.isFinite(likeCount) ? likeCount : undefined,
          commentCount: Number.isFinite(commentCount) ? commentCount : undefined,
          carouselItems: media.media_type === "CAROUSEL_ALBUM" ? carouselItems : undefined,
        });
      }

      if (result.paging?.next && result.paging?.cursors?.after) {
        nextCursorByAccount[instagramAccount.id] = result.paging.cursors.after;
      }
    }

    if (!hasInstagramAccount) {
      throw new InstagramPageRequiredError();
    }

    return {
      posts,
      nextCursor:
        Object.keys(nextCursorByAccount).length > 0
          ? JSON.stringify(nextCursorByAccount)
          : undefined,
    };
  },

  async fetchDirectMessages(context: AccountContext): Promise<InboxMessage[]> {
    const pages = await graphGet(
      "me/accounts?fields=id,name,access_token,instagram_business_account{id,username}",
      context.accessToken,
    );
    if (!Array.isArray(pages.data)) {
      throw new MetaGraphApiError("Instagram returned an invalid Pages response.", 502, null);
    }
    const messages: InboxMessage[] = [];
    let hasInstagramAccount = false;

    for (const page of pages.data ?? []) {
      const pageToken = page.access_token as string;
      const instagramAccount = page.instagram_business_account;
      if (!instagramAccount?.id) continue;
      hasInstagramAccount = true;

      const query = new URLSearchParams({
        platform: "instagram",
        fields: "id,updated_time,participants,messages.limit(100){id,message,from,created_time,to}",
        limit: "100",
      });
      const conversations = await graphGet(
        `${page.id}/conversations?${query.toString()}`,
        pageToken,
        { label: "[instagram:inbox] Page conversations", kind: "conversations" },
      );

      let pageMessageCount = 0;
      for (const conversation of conversations.data ?? []) {
        const participants = conversation.participants?.data ?? [];
        const customer = participants.find(
          (participant: { id?: string }) =>
            participant.id !== instagramAccount.id && participant.id !== page.id,
        );
        const conversationMessages = conversation.messages?.data ?? [];
        pageMessageCount += conversationMessages.length;
        for (const dm of conversationMessages) {
          const senderId = dm.from?.id;
          const fromBusiness = senderId === instagramAccount.id;
          const recipients = Array.isArray(dm.to?.data)
            ? dm.to.data
            : dm.to
              ? [dm.to]
              : [];
          const recipientId =
            customer?.id ||
            (fromBusiness
              ? recipients.find(
                  (person: { id?: string }) =>
                    person.id !== instagramAccount.id && person.id !== page.id,
                )?.id
              : senderId);
          messages.push({
            id: dm.id,
            platform: "instagram",
            type: "dm",
            senderName: fromBusiness
              ? "You"
              : dm.from?.username || dm.from?.name || customer?.name || "Instagram user",
            senderPhoto: "",
            text: dm.message || "",
            time: dm.created_time || conversation.updated_time || "",
            link: `https://www.instagram.com/direct/t/${conversation.id}`,
            replyTarget: {
              kind: "instagram-dm",
              id: `${page.id}|${recipientId || ""}`,
            },
          });
        }
      }
      console.info("[instagram:inbox] Page conversation summary", {
        conversationCount: conversations.data?.length ?? 0,
        messageCount: pageMessageCount,
      });
    }
    if (!hasInstagramAccount) {
      throw new InstagramPageRequiredError();
    }

    return messages;
  },

  async reply(
    context: AccountContext,
    message: InboxMessage,
    text: string,
  ): Promise<InboxReply | void> {
    if (message.replyTarget?.kind === "instagram-comment") {
      const pages = await graphGet(
        "me/accounts?fields=id,access_token",
        context.accessToken,
      );
      for (const page of pages.data ?? []) {
        try {
          const result = await graphPost(`${message.replyTarget.id}/replies`, page.access_token, {
            message: text,
          });
          return {
            id: result.id || `local-${Date.now()}`,
            senderName: "You",
            senderPhoto: "",
            text,
            time: new Date().toISOString(),
            isMe: true,
          };
        } catch {
          // Try the next managed page.
        }
      }
      throw new Error("Could not find an Instagram account with permission to reply.");
    }
    if (message.replyTarget?.kind === "instagram-dm") {
      const [pageId, recipientId] = message.replyTarget.id.split("|");
      if (!recipientId) {
        throw new Error("Could not identify the Instagram conversation recipient.");
      }
      const pages = await graphGet(
        "me/accounts?fields=id,access_token,instagram_business_account{id}",
        context.accessToken,
      );
      const page = (pages.data ?? []).find(
        (item: { id: string; instagram_business_account?: { id: string } }) =>
          item.id === pageId,
      );
      if (!page) throw new Error("Could not find the Instagram account for this conversation.");
      await graphPost(`${pageId}/messages`, page.access_token, {
        recipient: { id: recipientId },
        message: { text },
      });
      return;
    }
    throw new Error("This Instagram message cannot be replied to.");
  },

  async performCommentAction(context, message, action) {
    if (message.type !== "comment" || message.replyTarget?.kind !== "instagram-comment") {
      throw new Error("This Instagram item is not a comment.");
    }
    if (action === "like") {
      throw new Error("Instagram does not allow liking comments through this API.");
    }

    const pages = await graphGet(
      "me/accounts?fields=id,access_token,instagram_business_account{id}",
      context.accessToken,
    );
    let lastError: unknown;
    for (const page of pages.data ?? []) {
      if (!page.instagram_business_account?.id) continue;
      try {
        if (action === "delete") {
          const response = await fetch(
            `https://graph.facebook.com/${graphVersion}/${message.replyTarget.id}?access_token=${encodeURIComponent(page.access_token)}`,
            { method: "DELETE", cache: "no-store" },
          );
          const result = await response.json();
          if (!response.ok || result.success === false) {
            throw new Error(result.error?.message || "Instagram could not delete the comment.");
          }
        } else {
          await graphPost(message.replyTarget.id, page.access_token, { hide: true });
        }
        return;
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError instanceof Error
      ? lastError
      : new Error("Could not find the Instagram Page connection for this comment.");
  },
};
