import type {
  AccountContext,
  InboxMessage,
  InboxReply,
  PlatformAdapter,
} from "@/lib/platforms/types";

const graphVersion = process.env.META_GRAPH_VERSION || "v23.0";

async function graphGet(path: string, accessToken: string) {
  const separator = path.includes("?") ? "&" : "?";
  const response = await fetch(
    `https://graph.facebook.com/${graphVersion}/${path}${separator}access_token=${encodeURIComponent(accessToken)}`,
    { cache: "no-store" },
  );
  const data = await response.json();
  if (!response.ok) throw new Error(data.error?.message || "Instagram returned an account error.");
  return data;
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

      const conversations = await graphGet(
        `${instagramAccount.id}/conversations?fields=id,messages.limit(50){id,message,created_time,from,to}`,
        pageToken,
      );

      for (const conversation of conversations.data ?? []) {
        for (const dm of conversation.messages?.data ?? []) {
          messages.push({
            id: dm.id,
            platform: "instagram",
            type: "dm",
            senderName: dm.from?.username || dm.from?.name || "Instagram user",
            senderPhoto: "",
            text: dm.message || "",
            time: dm.created_time,
            link: `https://www.instagram.com/direct/t/${conversation.id}`,
            replyTarget: {
              kind: "instagram-dm",
              id: `${instagramAccount.id}|${dm.from?.id || conversation.id}`,
            },
          });
        }
      }
    }

    if (!hasInstagramAccount) {
      throw new Error(
        "No Instagram professional account is linked to an accessible Facebook Page. Link the account to a Page and grant instagram_basic.",
      );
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
      const [instagramId, recipientId] = message.replyTarget.id.split("|");
      const pages = await graphGet(
        "me/accounts?fields=id,access_token,instagram_business_account{id}",
        context.accessToken,
      );
      const page = (pages.data ?? []).find(
        (item: { instagram_business_account?: { id: string } }) =>
          item.instagram_business_account?.id === instagramId,
      );
      if (!page) throw new Error("Could not find the Instagram account for this conversation.");
      await graphPost(`${instagramId}/messages`, page.access_token, {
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
