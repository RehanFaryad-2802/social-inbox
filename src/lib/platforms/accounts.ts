import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { decryptToken } from "@/lib/token-crypto";
import type { AccountContext } from "@/lib/platforms/types";

type AccountRow = {
  platform: "google" | "facebook" | "instagram";
  access_token_encrypted: string;
  refresh_token_encrypted: string | null;
  expires_at: number | null;
  metadata: Record<string, unknown>;
};

export async function getAccounts(
  userId: string,
  platform: "google" | "facebook" | "instagram",
): Promise<AccountContext[]> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("connected_accounts")
    .select("platform,access_token_encrypted,refresh_token_encrypted,expires_at,metadata")
    .eq("user_id", userId)
    .eq("platform", platform);

  if (error) throw new Error(error.message);

  return ((data ?? []) as AccountRow[]).map((row) => ({
    accessToken: decryptToken(row.access_token_encrypted),
    refreshToken: row.refresh_token_encrypted
      ? decryptToken(row.refresh_token_encrypted)
      : undefined,
    expiresAt: row.expires_at ?? undefined,
    metadata: row.metadata ?? {},
  }));
}
