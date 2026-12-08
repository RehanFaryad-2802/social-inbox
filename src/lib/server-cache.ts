import "server-only";

import { decryptToken, encryptToken } from "@/lib/token-crypto";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import type { PlatformName } from "@/lib/platforms/types";

export type CacheEntity = "posts" | "comments" | "dms";

export type CacheItem<T> = {
  id: string;
  parentId?: string;
  sortTime?: string;
  data: T;
};

function expiryDate(retentionDays: number) {
  return retentionDays === 0
    ? "infinity"
    : new Date(Date.now() + retentionDays * 24 * 60 * 60 * 1000).toISOString();
}

export async function getCachePreferences(userId: string) {
  const { data, error } = await getSupabaseAdmin()
    .from("social_inbox_settings")
    .select("cache_enabled,cache_retention_days")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error(`Could not load cache settings. (${error.message})`);
  return {
    enabled: data?.cache_enabled ?? true,
    retentionDays: data?.cache_retention_days ?? 7,
  };
}

export async function readCachedItems<T>(
  userId: string,
  entity: CacheEntity,
  options: { platform?: PlatformName; limit?: number; parentId?: string; itemId?: string } = {},
) {
  const preferences = await getCachePreferences(userId);
  if (!preferences.enabled) return [];
  const supabase = getSupabaseAdmin();
  let query = supabase
    .from("social_inbox_cache_items")
    .select("platform,item_id,parent_id,sort_time,payload_encrypted,last_synced_at,expires_at")
    .eq("user_id", userId)
    .eq("entity_type", entity)
    .gt("expires_at", new Date().toISOString())
    .order("sort_time", { ascending: false });
  if (options.platform) query = query.eq("platform", options.platform);
  if (options.parentId) query = query.eq("parent_id", options.parentId);
  if (options.itemId) query = query.eq("item_id", options.itemId);
  if (options.limit) query = query.limit(options.limit);

  const { data, error } = await query;
  if (error) throw new Error(`Could not read cached ${entity}. (${error.message})`);
  return (data ?? []).map((row) => ({
    platform: row.platform as PlatformName,
    item: {
      id: row.item_id,
      parentId: row.parent_id ?? undefined,
      sortTime: row.sort_time,
      data: JSON.parse(decryptToken(row.payload_encrypted)) as T,
    },
    lastSyncedAt: row.last_synced_at,
  }));
}

export async function writeCachedItems<T>(
  userId: string,
  platform: PlatformName,
  entity: CacheEntity,
  items: CacheItem<T>[],
) {
  if (!items.length) return;
  const preferences = await getCachePreferences(userId);
  if (!preferences.enabled) return;

  const now = new Date().toISOString();
  const expiresAt = expiryDate(preferences.retentionDays);
  const rows = items.map((item) => ({
    user_id: userId,
    platform,
    entity_type: entity,
    item_id: item.id,
    parent_id: item.parentId ?? null,
    sort_time: item.sortTime && !Number.isNaN(Date.parse(item.sortTime))
      ? new Date(item.sortTime).toISOString()
      : now,
    payload_encrypted: encryptToken(JSON.stringify(item.data)),
    last_synced_at: now,
    expires_at: expiresAt,
  }));
  const { error } = await getSupabaseAdmin()
    .from("social_inbox_cache_items")
    .upsert(rows, { onConflict: "user_id,platform,entity_type,item_id" });
  if (error) throw new Error(`Could not save cached ${entity}. (${error.message})`);
}

export async function deleteCachedItems(
  userId: string,
  platform: PlatformName,
  entity: CacheEntity,
  itemIds: string[],
) {
  if (itemIds.length === 0) return;
  const { error } = await getSupabaseAdmin()
    .from("social_inbox_cache_items")
    .delete()
    .eq("user_id", userId)
    .eq("platform", platform)
    .eq("entity_type", entity)
    .in("item_id", itemIds);
  if (error) throw new Error(`Could not delete cached ${entity}. (${error.message})`);
}

export async function writeCacheSync(
  userId: string,
  platform: PlatformName,
  entity: CacheEntity,
  cursor: string | null,
) {
  const preferences = await getCachePreferences(userId);
  if (!preferences.enabled) return;
  const now = new Date().toISOString();
  const { error } = await getSupabaseAdmin()
    .from("social_inbox_cache_sync")
    .upsert(
      {
        user_id: userId,
        platform,
        entity_type: entity,
        cursor_encrypted: cursor ? encryptToken(cursor) : null,
        last_synced_at: now,
        expires_at: expiryDate(preferences.retentionDays),
        refreshing_until: null,
      },
      { onConflict: "user_id,platform,entity_type" },
    );
  if (error) throw new Error(`Could not save cache sync state. (${error.message})`);
}

export async function readCacheSync(userId: string, entity: CacheEntity) {
  const preferences = await getCachePreferences(userId);
  if (!preferences.enabled) return [];
  const { data, error } = await getSupabaseAdmin()
    .from("social_inbox_cache_sync")
    .select("platform,cursor_encrypted,last_synced_at")
    .eq("user_id", userId)
    .eq("entity_type", entity)
    .gt("expires_at", new Date().toISOString());
  if (error) throw new Error(`Could not read cache sync state. (${error.message})`);
  return (data ?? []).map((row) => ({
    platform: row.platform as PlatformName,
    cursor: row.cursor_encrypted ? decryptToken(row.cursor_encrypted) : null,
    lastSyncedAt: row.last_synced_at,
  }));
}
