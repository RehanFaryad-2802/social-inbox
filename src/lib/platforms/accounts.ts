import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { decryptToken } from "@/lib/token-crypto";
import type { AccountContext } from "@/lib/platforms/types";

type AccountRow = {
  user_id: string;
  platform: "google" | "facebook" | "instagram" | "tiktok" | "gmail";
  provider_account_id: string;
  access_token_encrypted: string;
  refresh_token_encrypted: string | null;
  expires_at: number | null;
  scopes: string[] | null;
  metadata: Record<string, unknown>;
};

export async function getAccounts(
  userId: string,
  platform: "google" | "facebook" | "instagram" | "tiktok" | "gmail",
): Promise<AccountContext[]> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("connected_accounts")
    .select("user_id,platform,provider_account_id,access_token_encrypted,refresh_token_encrypted,expires_at,scopes,metadata")
    .eq("user_id", userId)
    .eq("platform", platform);

  if (error) throw new Error(error.message);

  return ((data ?? []) as AccountRow[]).map((row) => ({
    userId: row.user_id,
    providerAccountId: row.provider_account_id,
    accessToken: decryptToken(row.access_token_encrypted),
    refreshToken: row.refresh_token_encrypted
      ? decryptToken(row.refresh_token_encrypted)
      : undefined,
    expiresAt: row.expires_at ?? undefined,
    scopes: row.scopes ?? [],
    metadata: row.metadata ?? {},
  }));
}
