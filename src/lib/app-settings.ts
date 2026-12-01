export type AppTheme = "light" | "dark" | "system";
export type AvatarStyle = "initials" | "icon" | "colorful";
export type CacheRetentionDays = 0 | 1 | 7 | 30;
export type RefreshIntervalMinutes = 0 | 1 | 5 | 15;
export type ItemsPerPage = 20 | 50 | 100;

export type AppSettings = {
  cacheEnabled: boolean;
  cacheRetentionDays: CacheRetentionDays;
  refreshIntervalMinutes: RefreshIntervalMinutes;
  itemsPerPage: ItemsPerPage;
  theme: AppTheme;
  avatarStyle: AvatarStyle;
};

export const defaultAppSettings: AppSettings = {
  cacheEnabled: true,
  cacheRetentionDays: 7,
  refreshIntervalMinutes: 5,
  itemsPerPage: 20,
  theme: "light",
  avatarStyle: "initials",
};

export function isCacheSchemaMissing(error: { code?: string }) {
  return ["42P01", "42703", "42883", "PGRST202", "PGRST204", "PGRST205"]
    .includes(error.code ?? "");
}

export function appSettingsFromRow(row: Record<string, unknown> | null): AppSettings {
  if (!row) return defaultAppSettings;
  return {
    cacheEnabled: typeof row.cache_enabled === "boolean"
      ? row.cache_enabled
      : defaultAppSettings.cacheEnabled,
    cacheRetentionDays: row.cache_retention_days === 0 || row.cache_retention_days === 1 ||
        row.cache_retention_days === 7 || row.cache_retention_days === 30
      ? row.cache_retention_days
      : defaultAppSettings.cacheRetentionDays,
    refreshIntervalMinutes: row.refresh_interval_minutes === 0 || row.refresh_interval_minutes === 1 ||
        row.refresh_interval_minutes === 5 || row.refresh_interval_minutes === 15
      ? row.refresh_interval_minutes
      : defaultAppSettings.refreshIntervalMinutes,
    itemsPerPage: row.items_per_page === 50 || row.items_per_page === 100
      ? row.items_per_page
      : defaultAppSettings.itemsPerPage,
    theme: row.theme === "dark" || row.theme === "system"
      ? row.theme
      : "light",
    avatarStyle: row.avatar_style === "icon" || row.avatar_style === "colorful"
      ? row.avatar_style
      : "initials",
  };
}

export function isAppSettings(value: unknown): value is AppSettings {
  if (!value || typeof value !== "object") return false;
  const settings = value as Record<string, unknown>;
  return (
    typeof settings.cacheEnabled === "boolean" &&
    (settings.cacheRetentionDays === 0 || settings.cacheRetentionDays === 1 ||
      settings.cacheRetentionDays === 7 || settings.cacheRetentionDays === 30) &&
    (settings.refreshIntervalMinutes === 0 || settings.refreshIntervalMinutes === 1 ||
      settings.refreshIntervalMinutes === 5 || settings.refreshIntervalMinutes === 15) &&
    (settings.itemsPerPage === 20 || settings.itemsPerPage === 50 || settings.itemsPerPage === 100) &&
    (settings.theme === "light" || settings.theme === "dark" || settings.theme === "system") &&
    (settings.avatarStyle === "initials" || settings.avatarStyle === "icon" ||
      settings.avatarStyle === "colorful")
  );
}

export function mergeAppSettings(
  current: AppSettings,
  patch: unknown,
): AppSettings | null {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) return null;
  const entries = Object.entries(patch);
  const allowed = new Set([
    "cacheEnabled",
    "cacheRetentionDays",
    "refreshIntervalMinutes",
    "itemsPerPage",
    "theme",
    "avatarStyle",
  ]);
  if (entries.length === 0 || entries.some(([key]) => !allowed.has(key))) return null;
  const merged = { ...current, ...patch };
  return isAppSettings(merged) ? merged : null;
}
