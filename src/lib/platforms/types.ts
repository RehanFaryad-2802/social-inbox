export type PlatformName = "youtube" | "facebook" | "instagram";
export type MessageType = "comment" | "dm";

export type InboxReply = {
  id: string;
  senderName: string;
  senderPhoto: string;
  text: string;
  time: string;
  isMe: boolean;
};

export type InboxMessage = {
  id: string;
  platform: PlatformName;
  type: MessageType;
  senderName: string;
  senderPhoto: string;
  text: string;
  time: string;
  link: string;
  isRead?: boolean;
  isDone?: boolean;
  isStarred?: boolean;
  isReplied?: boolean;
  replies?: InboxReply[];
  replyTarget?: {
    kind: "youtube-comment" | "facebook-comment" | "facebook-dm" | "instagram-comment" | "instagram-dm";
    id: string;
  };
};

export type AccountContext = {
  userId: string;
  providerAccountId: string;
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
  metadata: Record<string, unknown>;
};

export type PlatformAdapter = {
  connect(): string;
  fetchMessages(context: AccountContext): Promise<InboxMessage[]>;
  fetchDirectMessages?(context: AccountContext): Promise<InboxMessage[]>;
  reply(context: AccountContext, message: InboxMessage, text: string): Promise<InboxReply | void>;
  performCommentAction?(
    context: AccountContext,
    message: InboxMessage,
    action: "hide" | "delete" | "like",
  ): Promise<void>;
};
