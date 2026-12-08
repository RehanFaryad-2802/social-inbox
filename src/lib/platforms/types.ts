export type PlatformName = "youtube" | "facebook" | "instagram" | "tiktok" | "gmail";
export type ConnectionStatus = "connected" | "token_expired" | "not_connected" | "no_page" | "unavailable";
export type MessageType = "comment" | "dm";

export type InboxReply = {
  id: string;
  senderName: string;
  senderEmail?: string;
  senderPhoto: string;
  text: string;
  snippet?: string;
  htmlBody?: string;
  time: string;
  isMe: boolean;
};

export type InboxMessage = {
  id: string;
  platform: PlatformName;
  type: MessageType;
  senderName: string;
  senderEmail?: string;
  senderPhoto: string;
  text: string;
  subject?: string;
  snippet?: string;
  replyToAddress?: string;
  time: string;
  link: string;
  postId?: string;
  isRead?: boolean;
  isDone?: boolean;
  isStarred?: boolean;
  isReplied?: boolean;
  gmailHistoryId?: string;
  replies?: InboxReply[];
  replyTarget?:
    | {
        kind: "gmail-dm";
        id: string;
        accountId: string;
      }
    | {
        kind: "youtube-comment" | "facebook-comment" | "facebook-dm" | "instagram-comment" | "instagram-dm";
        id: string;
      };
};

export type SocialPostMedia = {
  id: string;
  mediaType: "image" | "video";
  mediaUrl?: string;
  thumbnailUrl?: string;
};

export type SocialPost = {
  id: string;
  platform: PlatformName;
  caption: string;
  publishedAt: string;
  permalink: string;
  mediaType: "image" | "video" | "carousel";
  thumbnailUrl?: string;
  mediaUrl?: string;
  videoId?: string;
  likeCount?: number;
  commentCount?: number;
  viewCount?: number;
  embedUrl?: string;
  carouselItems?: SocialPostMedia[];
};

export type SocialPostsPage = {
  posts: SocialPost[];
  nextCursor?: string;
};

export type AccountContext = {
  userId: string;
  providerAccountId: string;
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
  scopes: string[];
  metadata: Record<string, unknown>;
};

export type PlatformAdapter = {
  connect(): string;
  fetchMessages(context: AccountContext): Promise<InboxMessage[]>;
  fetchPosts?(context: AccountContext, cursor?: string): Promise<SocialPostsPage>;
  fetchDirectMessages?(context: AccountContext): Promise<InboxMessage[]>;
  reply(context: AccountContext, message: InboxMessage, text: string): Promise<InboxReply | void>;
  markRead?(context: AccountContext, threadId: string): Promise<void>;
  markUnread?(context: AccountContext, threadId: string): Promise<void>;
  performCommentAction?(
    context: AccountContext,
    message: InboxMessage,
    action: "hide" | "delete" | "like",
  ): Promise<void>;
};
