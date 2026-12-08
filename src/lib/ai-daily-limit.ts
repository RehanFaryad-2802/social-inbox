import { getSupabaseAdmin } from "@/lib/supabase-admin";

const defaultAiDailyLimit = 100;
const maximumAiDailyLimit = 2_147_483_647;

export function getAiDailyLimit() {
  const configuredLimit = process.env.AI_DAILY_LIMIT?.trim();
  if (!configuredLimit) return defaultAiDailyLimit;

  const limit = Number(configuredLimit);
  if (!Number.isInteger(limit) || limit < 1 || limit > maximumAiDailyLimit) {
    throw new Error("AI_DAILY_LIMIT must be a whole number between 1 and 2147483647.");
  }
  return limit;
}

export async function consumeAiDailyLimit(userId: string) {
  const limit = getAiDailyLimit();
  const { data, error } = await getSupabaseAdmin().rpc(
    "consume_social_inbox_ai_daily_limit",
    { target_user_id: userId, daily_limit: limit },
  );
  if (error) {
    throw new Error(`Could not check the daily AI limit (database code: ${error.code || "unknown"}).`);
  }
  if (typeof data !== "boolean") {
    throw new Error("The daily AI limit check returned an invalid response.");
  }
  return { allowed: data, limit };
}
