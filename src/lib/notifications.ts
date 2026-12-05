import type { InboxMessage } from "@/lib/platforms/types";
import { getNotificationConversationId } from "@/lib/platforms/conversation-key";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

export async function fetchNotifications(userId: string, messages: InboxMessage[]) {
  const incoming = messages.filter(
    (message) => message.id && message.senderName !== "You",
  );
  if (incoming.length === 0) return;

  const supabase = getSupabaseAdmin();
  const messageIds = [...new Set(incoming.map((message) => message.id))];
  const { data: existing, error: selectError } = await supabase
    .from("notifications")
    .select("platform,message_id")
    .eq("user_id", userId)
    .in("message_id", messageIds);
  if (selectError) throw selectError;

  const existingKeys = new Set(
    (existing ?? []).map((notification) => `${notification.platform}:${notification.message_id}`),
  );
  const rows = incoming
    .filter((message) => !existingKeys.has(`${message.platform}:${message.id}`))
    .map((message) => ({
      user_id: userId,
      platform: message.platform,
      message_id: message.id,
      message_text: (message.snippet || message.text).slice(0, 500),
      sender_name: message.senderName,
      conversation_id: getNotificationConversationId(message),
    }));
  if (rows.length === 0) return;

  const { error } = await supabase
    .from("notifications")
    .upsert(rows, {
      onConflict: "user_id,platform,message_id",
      ignoreDuplicates: true,
    });
  if (error) throw error;
}
