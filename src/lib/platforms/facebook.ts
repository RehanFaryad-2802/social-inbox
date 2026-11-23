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
  if (!response.ok) throw new Error(data.error?.message || "Facebook returned an account error.");
  return data;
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
    if (!pages.data?.length) {
      throw new Error(
        "Facebook login succeeded, but no Pages are available to this account. Confirm it has Page access and pages_show_list was granted.",
      );
    }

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

      const conversations = await graphGet(
        `${page.id}/conversations?fields=id,messages.limit(50){id,message,created_time,from,to}`,
        pageToken,
      );

      for (const conversation of conversations.data ?? []) {
        for (const dm of conversation.messages?.data ?? []) {
          messages.push({
            id: dm.id,
            platform: "facebook",
            type: "dm",
            senderName: dm.from?.name || "Facebook user",
            senderPhoto: dm.from?.id
              ? `https://graph.facebook.com/${graphVersion}/${dm.from.id}/picture`
              : "",
            text: dm.message || "",
            time: dm.created_time,
            link: `https://www.facebook.com/${conversation.id}`,
            replyTarget: {
              kind: "facebook-dm",
              id: `${page.id}|${dm.from?.id || conversation.id}`,
            },
          });
        }
      }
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
