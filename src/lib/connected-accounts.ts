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
  let existingRefreshTokenEncrypted: string | null = null;
  if (input.platform === "google" && !input.refreshToken) {
    const { data, error } = await supabase
      .from("connected_accounts")
      .select("refresh_token_encrypted")
      .eq("user_id", input.userId)
      .eq("platform", input.platform)
      .eq("provider_account_id", input.providerAccountId)
      .maybeSingle();
    if (error) throw new Error(`Could not preserve the Google refresh token: ${error.message}`);
    existingRefreshTokenEncrypted = data?.refresh_token_encrypted ?? null;
  }
  const row = {
    user_id: input.userId,
    platform: input.platform,
    provider_account_id: input.providerAccountId,
    access_token_encrypted: encryptToken(input.accessToken),
    refresh_token_encrypted: input.refreshToken
      ? encryptToken(input.refreshToken)
      : input.platform === "google"
        ? existingRefreshTokenEncrypted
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

export async function updateConnectedAccessToken(input: {
  userId: string;
  platform: SaveAccountInput["platform"];
  providerAccountId: string;
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
}) {
  const supabase = getSupabaseAdmin();
  const update: {
    access_token_encrypted: string;
    refresh_token_encrypted?: string;
    expires_at: number;
  } = {
    access_token_encrypted: encryptToken(input.accessToken),
    expires_at: input.expiresAt,
  };
  if (input.refreshToken) {
    update.refresh_token_encrypted = encryptToken(input.refreshToken);
  }

  const { data, error } = await supabase
    .from("connected_accounts")
    .update(update)
    .eq("user_id", input.userId)
    .eq("platform", input.platform)
    .eq("provider_account_id", input.providerAccountId)
    .select("user_id")
    .maybeSingle();
  if (error) throw new Error(`Could not save the refreshed ${input.platform} token: ${error.message}`);
  if (!data) throw new Error(`The connected ${input.platform} account could not be found.`);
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
