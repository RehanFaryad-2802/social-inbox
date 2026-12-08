import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import {
  appSettingsFromRow,
  areFilterDefaultsEqual,
  defaultAppSettings,
  isCacheSchemaMissing,
  mergeAppSettings,
  type AppSettings,
} from "@/lib/app-settings";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { getNoticeById } from "@/lib/notices";

function toDatabaseRow(
  userId: string,
  settings: AppSettings,
  filterDefaultsAvailable: boolean,
) {
  return {
    user_id: userId,
    cache_enabled: settings.cacheEnabled,
    cache_retention_days: settings.cacheRetentionDays,
    refresh_interval_minutes: settings.refreshIntervalMinutes,
    items_per_page: settings.itemsPerPage,
    theme: settings.theme,
    avatar_style: settings.avatarStyle,
    ai_suggestions_enabled: settings.aiSuggestionsEnabled,
    ai_consent_accepted: settings.aiConsentAccepted,
    publish_dry_run: settings.publishDryRun,
    ai_style: settings.aiStyle,
    ...(filterDefaultsAvailable ? { filter_defaults: settings.filterDefaults } : {}),
    updated_at: new Date().toISOString(),
  };
}

async function loadSettings(userId: string) {
  const { data, error } = await getSupabaseAdmin()
    .from("social_inbox_settings")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    if (isCacheSchemaMissing(error)) {
      return {
        settings: defaultAppSettings,
        storageAvailable: false,
        filterDefaultsAvailable: false,
        themeSaved: false,
      };
    }
    throw new Error(`Could not load settings. (${error.message})`);
  }
  let filterDefaultsAvailable = Boolean(
    data && Object.prototype.hasOwnProperty.call(data, "filter_defaults"),
  );
  if (!data) {
    const { error: filterDefaultsError } = await getSupabaseAdmin()
      .from("social_inbox_settings")
      .select("filter_defaults")
      .limit(1);
    if (filterDefaultsError && !isCacheSchemaMissing(filterDefaultsError)) {
      throw new Error(`Could not check saved-filter storage. (${filterDefaultsError.message})`);
    }
    filterDefaultsAvailable = !filterDefaultsError;
  }
  return {
    settings: appSettingsFromRow(data),
    storageAvailable: true,
    filterDefaultsAvailable,
    themeSaved: data?.theme === "light" || data?.theme === "dark" || data?.theme === "system",
  };
}

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }
  try {
    const userId = session.user.id;
    const supabase = getSupabaseAdmin();
    const stored = await loadSettings(userId);
    if (!stored.storageAvailable) {
      return NextResponse.json(
        {
          settings: stored.settings,
          cacheStats: { items: 0, bytes: 0 },
          storageAvailable: false,
          filterDefaultsAvailable: false,
          themeSaved: stored.themeSaved,
          warning: getNoticeById("settings-storage-migration").message,
        },
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    const { data: cacheRows, error: cacheError } = await supabase.rpc(
      "social_inbox_cache_stats",
      { target_user_id: userId },
    );
    if (cacheError && isCacheSchemaMissing(cacheError)) {
      return NextResponse.json(
        {
          settings: stored.settings,
          cacheStats: { items: 0, bytes: 0 },
          storageAvailable: false,
          filterDefaultsAvailable: stored.filterDefaultsAvailable,
          themeSaved: stored.themeSaved,
          warning: getNoticeById("cache-storage-migration").message,
        },
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    if (cacheError) throw new Error(`Could not read cache size. (${cacheError.message})`);
    const cacheStats = {
      items: Number(Array.isArray(cacheRows) ? cacheRows[0]?.item_count ?? 0 : 0),
      bytes: Number(Array.isArray(cacheRows) ? cacheRows[0]?.byte_count ?? 0 : 0),
    };
    return NextResponse.json(
      {
        settings: stored.settings,
        cacheStats,
        storageAvailable: true,
        filterDefaultsAvailable: stored.filterDefaultsAvailable,
        themeSaved: stored.themeSaved,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not load settings." },
      { status: 503 },
    );
  }
}

export async function PATCH(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }
  let patch: unknown;
  try {
    patch = await request.json();
  } catch {
    return NextResponse.json({ error: "The settings request was invalid." }, { status: 400 });
  }

  const userId = session.user.id;
  try {
    const supabase = getSupabaseAdmin();
    const stored = await loadSettings(userId);
    if (!stored.storageAvailable) {
      return NextResponse.json(
        { error: "Apply the Supabase cache/settings migration before saving settings." },
        { status: 503 },
      );
    }
    const previousSettings = stored.settings;
    const settings = mergeAppSettings(previousSettings, patch);
    if (!settings) {
      return NextResponse.json({ error: "Choose valid settings values." }, { status: 400 });
    }
    const filterDefaultsChanged = !areFilterDefaultsEqual(
      settings.filterDefaults,
      previousSettings.filterDefaults,
    );
    if (!stored.filterDefaultsAvailable && filterDefaultsChanged) {
      return NextResponse.json(
        { error: "Apply the saved-filter migration before syncing filter defaults to your account." },
        { status: 503 },
      );
    }
    const { error } = await supabase
      .from("social_inbox_settings")
      .upsert(toDatabaseRow(userId, settings, stored.filterDefaultsAvailable), { onConflict: "user_id" });
    if (error) throw new Error(`Could not save settings. (${error.message})`);

    if (previousSettings.cacheEnabled && !settings.cacheEnabled) {
      const { error: itemsError } = await supabase
        .from("social_inbox_cache_items")
        .delete()
        .eq("user_id", userId);
      if (itemsError) throw new Error(`Settings were saved, but cached items could not be cleared. (${itemsError.message})`);
      const { error: syncError } = await supabase
        .from("social_inbox_cache_sync")
        .delete()
        .eq("user_id", userId);
      if (syncError) throw new Error(`Settings were saved, but cache sync data could not be cleared. (${syncError.message})`);
    } else if (previousSettings.cacheRetentionDays !== settings.cacheRetentionDays) {
      const { error: expiryError } = await supabase.rpc("set_social_cache_expiry", {
        target_user_id: userId,
        retention_days: settings.cacheRetentionDays,
      });
      if (expiryError) throw new Error(`Settings were saved, but cache expiry could not be updated. (${expiryError.message})`);
    }

    return NextResponse.json(
      { settings, filterDefaultsAvailable: stored.filterDefaultsAvailable },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not save settings." },
      { status: 503 },
    );
  }
}
