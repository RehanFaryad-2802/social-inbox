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

export class FacebookNoPageError extends Error {
  constructor() {
    super(
      "Facebook login succeeded, but no Pages are available to this account. Confirm it has Page access and pages_show_list was granted.",
    );
    this.name = "FacebookNoPageError";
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
    console.error(diagnostic?.label ?? "[facebook:graph] Request failed", {
      status: null,
      error: { message: errorMessage, code: null },
    });
    throw new Error("Could not reach Facebook. Check the server connection and try again.");
  }
  const body = await response.text();
  let data: ReturnType<typeof JSON.parse> = {};
  let parseError: string | null = null;
  try {
    data = body ? JSON.parse(body) : {};
  } catch {
    parseError = `Facebook returned an invalid response (HTTP ${response.status}).`;
  }
  const errorMessage =
    typeof data.error?.message === "string"
      ? data.error.message.replaceAll(accessToken, "[REDACTED]")
      : parseError ?? (response.ok ? null : `Facebook returned HTTP ${response.status}.`);
  if (!response.ok || data.error || parseError) {
    const graphErrorCode =
      typeof data.error?.code === "number" ? data.error.code : null;
    console.error(diagnostic?.label ?? "[facebook:graph] Request failed", {
      status: response.status,
      error: {
        message: errorMessage || "Facebook returned an account error.",
        code: graphErrorCode,
      },
    });
    throw new MetaGraphApiError(
      errorMessage || "Facebook returned an account error.",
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

export async function hasFacebookPage(context: AccountContext): Promise<boolean> {
  const pages = await graphGet("me/accounts?fields=id,name,access_token", context.accessToken);
  if (!Array.isArray(pages.data)) {
    throw new MetaGraphApiError("Facebook returned an invalid Pages response.", 502, null);
  }
  return pages.data.length > 0;
}

export async function listFacebookPages(context: AccountContext) {
  const pages = await graphGet("me/accounts?fields=id,name,access_token", context.accessToken);
  if (!Array.isArray(pages.data)) {
    throw new MetaGraphApiError("Facebook returned an invalid Pages response.", 502, null);
  }
  return pages.data.flatMap((page: { id?: unknown; name?: unknown; access_token?: unknown }) =>
    typeof page.id === "string" && typeof page.name === "string" && typeof page.access_token === "string"
      ? [{ id: page.id, name: page.name }]
      : [],
  );
}

export async function fetchFacebookAccountAnalytics(context: AccountContext) {
  const pages = await graphGet(
    "me/accounts?fields=id,name,followers_count",
    context.accessToken,
  );
  if (!Array.isArray(pages.data)) {
    throw new MetaGraphApiError("Facebook returned an invalid Pages response.", 502, null);
  }
  const validPages = pages.data.filter((page: { id?: unknown }) => typeof page.id === "string");
  if (validPages.length === 0) throw new FacebookNoPageError();
  const followerCounts = validPages
    .map((page: { followers_count?: unknown }) => readCount(page.followers_count))
    .filter((count: number | null): count is number => count !== null);
  return {
    accountName: validPages.map((page: { name?: unknown }) =>
      typeof page.name === "string" ? page.name : "",
    ).filter(Boolean).join(", ") || "Facebook Page",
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
  if (!response.ok) throw new Error(data.error?.message || "Facebook could not send the reply.");
  return data;
}

export const facebook: PlatformAdapter = {
  connect() {
    return "/api/connect/facebook";
  },

  async fetchMessages(context: AccountContext): Promise<InboxMessage[]> {
    const pages = await graphGet("me/accounts?fields=id,name,access_token", context.accessToken);
    if (!Array.isArray(pages.data)) {
      throw new MetaGraphApiError("Facebook returned an invalid Pages response.", 502, null);
    }
    if (pages.data.length === 0) throw new FacebookNoPageError();

    const messages: InboxMessage[] = [];

    for (const page of pages.data ?? []) {
      const pageToken = page.access_token as string;

      const posts = await graphGet(
        `${page.id}/feed?fields=id,message,permalink_url,comments.limit(100){id,message,created_time,from,permalink_url,comments.limit(100){id,message,created_time,from,permalink_url}}`,
        pageToken,
      );

      for (const post of posts.data ?? []) {
        for (const comment of post.comments?.data ?? []) {
          const replies: InboxReply[] = (comment.comments?.data ?? []).map(
            (reply: {
              id: string;
              message?: string;
              created_time?: string;
              from?: { id?: string; name?: string };
            }) => ({
              id: reply.id,
              senderName: reply.from?.name || "Facebook user",
              senderPhoto: reply.from?.id
                ? `https://graph.facebook.com/${graphVersion}/${reply.from.id}/picture`
                : "",
              text: reply.message || "",
              time: reply.created_time || "",
              isMe: reply.from?.id === page.id,
            }),
          );
          messages.push({
            id: comment.id,
            postId: post.id,
            platform: "facebook",
            type: "comment",
            senderName: comment.from?.name || "Facebook user",
            senderPhoto: comment.from?.id
              ? `https://graph.facebook.com/${graphVersion}/${comment.from.id}/picture`
              : "",
            text: comment.message || "",
            time: comment.created_time || "",
            link: comment.permalink_url || post.permalink_url || `https://facebook.com/${page.id}`,
            replies,
            replyTarget: { kind: "facebook-comment", id: comment.id },
          });
        }
      }
    }

    return messages;
  },

  async fetchPosts(context, cursor): Promise<SocialPostsPage> {
    const pages = await graphGet("me/accounts?fields=id,name,access_token", context.accessToken);
    const cursorByPage: Record<string, string> = cursor ? JSON.parse(cursor) : {};
    const nextCursorByPage: Record<string, string> = {};
    const posts: SocialPost[] = [];

    for (const page of pages.data ?? []) {
      const query = new URLSearchParams({
        fields:
          "id,message,created_time,permalink_url,full_picture,attachments{media,type,target,url,subattachments},likes.summary(true),comments.summary(true)",
        limit: "25",
      });
      if (cursorByPage[page.id]) query.set("after", cursorByPage[page.id]);
      const result = await graphGet(`${page.id}/posts?${query.toString()}`, page.access_token);

      for (const post of result.data ?? []) {
        const attachment = post.attachments?.data?.[0];
        const isVideo =
          String(attachment?.type ?? "").includes("video") ||
          Boolean(attachment?.media?.source);
        const isCarousel =
          attachment?.type === "album" ||
          (attachment?.subattachments?.data?.length ?? 0) > 1;
        const carouselItems = (attachment?.subattachments?.data ?? []).map(
          (item: {
            target?: { id?: string };
            media?: { source?: string; image?: { src?: string } };
            type?: string;
          }) => ({
            id: item.target?.id || `${post.id}-${posts.length}`,
            mediaType: item.type?.includes("video") || item.media?.source ? "video" as const : "image" as const,
            mediaUrl: item.media?.source || item.media?.image?.src,
            thumbnailUrl: item.media?.image?.src || item.media?.source,
          }),
        );
        const likeCount = Number(post.likes?.summary?.total_count);
        const commentCount = Number(post.comments?.summary?.total_count);
        posts.push({
          id: post.id,
          platform: "facebook",
          caption: post.message || "",
          publishedAt: post.created_time || "",
          permalink: post.permalink_url || `https://www.facebook.com/${post.id}`,
          mediaType: isCarousel ? "carousel" : isVideo ? "video" : "image",
          mediaUrl: attachment?.media?.source,
          thumbnailUrl: attachment?.media?.image?.src || post.full_picture,
          likeCount: Number.isFinite(likeCount) ? likeCount : undefined,
          commentCount: Number.isFinite(commentCount) ? commentCount : undefined,
          carouselItems: isCarousel ? carouselItems : undefined,
        });
      }

      if (result.paging?.next && result.paging?.cursors?.after) {
        nextCursorByPage[page.id] = result.paging.cursors.after;
      }
    }

    return {
      posts,
      nextCursor:
        Object.keys(nextCursorByPage).length > 0
          ? JSON.stringify(nextCursorByPage)
          : undefined,
    };
  },

  async fetchDirectMessages(context: AccountContext): Promise<InboxMessage[]> {
    const pages = await graphGet("me/accounts?fields=id,name,access_token", context.accessToken);
    if (!Array.isArray(pages.data)) {
      throw new MetaGraphApiError("Facebook returned an invalid Pages response.", 502, null);
    }
    if (pages.data.length === 0) throw new FacebookNoPageError();

    const messages: InboxMessage[] = [];
    for (const page of pages.data ?? []) {
      const pageToken = page.access_token as string;
      const query = new URLSearchParams({
        platform: "messenger",
        fields: "id,updated_time,participants,messages.limit(100){id,message,from,created_time,to}",
        limit: "100",
      });
      const conversations = await graphGet(
        `${page.id}/conversations?${query.toString()}`,
        pageToken,
        { label: "[facebook:inbox] Page conversations", kind: "conversations" },
      );

      let pageMessageCount = 0;
      for (const conversation of conversations.data ?? []) {
        const participants = conversation.participants?.data ?? [];
        const customer = participants.find(
          (participant: { id?: string }) => participant.id !== page.id,
        );
        const conversationMessages = conversation.messages?.data ?? [];
        pageMessageCount += conversationMessages.length;
        for (const dm of conversationMessages) {
          const senderId = dm.from?.id;
          const fromPage = senderId === page.id;
          const recipients = Array.isArray(dm.to?.data)
            ? dm.to.data
            : dm.to
              ? [dm.to]
              : [];
          const recipientId =
            customer?.id ||
            (fromPage
              ? recipients.find((person: { id?: string }) => person.id !== page.id)?.id
              : senderId);
          messages.push({
            id: dm.id,
            platform: "facebook",
            type: "dm",
            senderName: fromPage
              ? "You"
              : dm.from?.name || customer?.name || "Facebook user",
            senderPhoto: !fromPage && dm.from?.id
              ? `https://graph.facebook.com/${graphVersion}/${dm.from.id}/picture`
              : "",
            text: dm.message || "",
            time: dm.created_time || conversation.updated_time || "",
            link: `https://www.facebook.com/${conversation.id}`,
            replyTarget: {
              kind: "facebook-dm",
              id: `${page.id}|${recipientId || ""}`,
            },
          });
        }
      }
      console.info("[facebook:inbox] Page conversation summary", {
        conversationCount: conversations.data?.length ?? 0,
        messageCount: pageMessageCount,
      });
    }
    return messages;
  },

  async reply(context: AccountContext, message: InboxMessage, text: string) {
    if (message.replyTarget?.kind === "facebook-comment") {
      const pages = await graphGet(
        "me/accounts?fields=id,access_token",
        context.accessToken,
      );
      for (const page of pages.data ?? []) {
        try {
          const result = await graphPost(`${message.replyTarget.id}/comments`, page.access_token, {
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
      throw new Error("Could not find a Page with permission to reply.");
    }
    if (message.replyTarget?.kind === "facebook-dm") {
      const [pageId, recipientId] = message.replyTarget.id.split("|");
      if (!recipientId) throw new Error("Could not identify the Facebook conversation recipient.");
      const pages = await graphGet(
        "me/accounts?fields=id,access_token",
        context.accessToken,
      );
      const page = (pages.data ?? []).find((item: { id: string }) => item.id === pageId);
      if (!page) throw new Error("Could not find the Facebook Page for this conversation.");
      await graphPost(`${pageId}/messages`, page.access_token, {
        recipient: { id: recipientId },
        message: { text },
      });
      return;
    }
    throw new Error("This Facebook message cannot be replied to.");
  },

  async performCommentAction(context, message, action) {
    if (message.type !== "comment" || message.replyTarget?.kind !== "facebook-comment") {
      throw new Error("This Facebook item is not a comment.");
    }
    const pages = await graphGet("me/accounts?fields=id,access_token", context.accessToken);
    let lastError: unknown;
    for (const page of pages.data ?? []) {
      try {
        if (action === "delete") {
          const response = await fetch(
            `https://graph.facebook.com/${graphVersion}/${message.replyTarget.id}?access_token=${encodeURIComponent(page.access_token)}`,
            { method: "DELETE", cache: "no-store" },
          );
          const result = await response.json();
          if (!response.ok || result.success === false) {
            throw new Error(result.error?.message || "Facebook could not delete the comment.");
          }
        } else {
          await graphPost(
            action === "like"
              ? `${message.replyTarget.id}/likes`
              : message.replyTarget.id,
            page.access_token,
            action === "hide" ? { is_hidden: true } : {},
          );
        }
        return;
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError instanceof Error
      ? lastError
      : new Error("Could not find a Facebook Page with permission for this action.");
  },
};
