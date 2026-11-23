import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { encryptToken } from "@/lib/token-crypto";

type SaveAccountInput = {
  userId: string;
  platform: "google" | "facebook" | "instagram";
  providerAccountId: string;
  accessToken: string;
  refreshToken?: string | null;
  expiresAt?: number | null;
  scopes?: string[];
  metadata?: Record<string, unknown>;
};

export async function saveConnectedAccount(input: SaveAccountInput) {
  const supabase = getSupabaseAdmin();
  const row = {
    user_id: input.userId,
    platform: input.platform,
    provider_account_id: input.providerAccountId,
    access_token_encrypted: encryptToken(input.accessToken),
    refresh_token_encrypted: input.refreshToken
      ? encryptToken(input.refreshToken)
      : null,
    expires_at: input.expiresAt ?? null,
    scopes: input.scopes ?? [],
    metadata: input.metadata ?? {},
  };

  const { error } = await supabase
    .from("connected_accounts")
    .upsert(row, { onConflict: "user_id,platform,provider_account_id" });

  if (error) {
    throw new Error(`Could not save the ${input.platform} account: ${error.message}`);
  }
}

export async function deleteConnectedAccount(
  userId: string,
  platform: SaveAccountInput["platform"],
) {
  const supabase = getSupabaseAdmin();
  const { error } = await supabase
    .from("connected_accounts")
    .delete()
    .eq("user_id", userId)
    .eq("platform", platform);

  if (error) {
    throw new Error(`Could not disconnect ${platform}: ${error.message}`);
  }
}

export async function deleteOtherInstagramConnections(
  userId: string,
  keepProviderAccountId: string,
) {
  const supabase = getSupabaseAdmin();
  const { error } = await supabase
    .from("connected_accounts")
    .delete()
    .eq("user_id", userId)
    .eq("platform", "instagram")
    .neq("provider_account_id", keepProviderAccountId);

  if (error) {
    throw new Error(`Could not update the Instagram connection: ${error.message}`);
  }
}
