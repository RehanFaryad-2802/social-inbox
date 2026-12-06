export type AppTheme = "light" | "dark" | "system";
export type AvatarStyle = "initials" | "icon" | "colorful";
export type CacheRetentionDays = 0 | 1 | 7 | 30;
export type RefreshIntervalMinutes = 0 | 1 | 5 | 15;
export type ItemsPerPage = 20 | 50 | 100;
export type SavedPostFilters = {
  platform: "all" | "youtube" | "facebook" | "instagram" | "tiktok";
  type: "all" | "video" | "image" | "text";
  date: "all" | "today" | "7days" | "30days";
  sort: "newest" | "oldest";
  hasComments?: boolean;
  unreadCommentsOnly: boolean;
};
export type SavedInboxFilters = {
  platform: "all" | "youtube" | "facebook" | "instagram" | "gmail" | "tiktok";
  type: "all" | "comment" | "dm";
  read: "all" | "unread";
  status: "inbox" | "starred" | "done";
  date: "all" | "today" | "7days" | "30days";
  sort: "newest" | "oldest";
};
export type FilterDefaults = {
  posts: SavedPostFilters;
  inbox: SavedInboxFilters;
  saved: {
    posts: boolean;
    inbox: boolean;
  };
};

export const defaultFilterDefaults: FilterDefaults = {
  posts: {
    platform: "all",
    type: "all",
    date: "all",
    sort: "newest",
    hasComments: false,
    unreadCommentsOnly: false,
  },
  inbox: {
    platform: "all",
    type: "dm",
    read: "all",
    status: "inbox",
    date: "all",
    sort: "newest",
  },
  saved: {
    posts: false,
    inbox: false,
  },
};

function isSavedPostFilters(value: unknown): value is SavedPostFilters {
  if (!isRecord(value)) return false;
  return (
    ["all", "youtube", "facebook", "instagram", "tiktok"].includes(String(value.platform)) &&
    ["all", "video", "image", "text"].includes(String(value.type)) &&
    ["all", "today", "7days", "30days"].includes(String(value.date)) &&
    ["newest", "oldest"].includes(String(value.sort)) &&
    (value.hasComments === undefined || typeof value.hasComments === "boolean") &&
    typeof value.unreadCommentsOnly === "boolean"
  );
}

function isSavedInboxFilters(value: unknown): value is SavedInboxFilters {
  if (!isRecord(value)) return false;
  return (
    ["all", "youtube", "facebook", "instagram", "gmail", "tiktok"].includes(String(value.platform)) &&
    ["all", "comment", "dm"].includes(String(value.type)) &&
    ["all", "unread"].includes(String(value.read)) &&
    ["inbox", "starred", "done"].includes(String(value.status)) &&
    ["all", "today", "7days", "30days"].includes(String(value.date)) &&
    ["newest", "oldest"].includes(String(value.sort))
  );
}

export type AppSettings = {
  cacheEnabled: boolean;
  cacheRetentionDays: CacheRetentionDays;
  refreshIntervalMinutes: RefreshIntervalMinutes;
  itemsPerPage: ItemsPerPage;
  theme: AppTheme;
  avatarStyle: AvatarStyle;
  aiSuggestionsEnabled: boolean;
  aiConsentAccepted: boolean;
  filterDefaults: FilterDefaults;
};

export const defaultAppSettings: AppSettings = {
  cacheEnabled: true,
  cacheRetentionDays: 7,
  refreshIntervalMinutes: 5,
  itemsPerPage: 20,
  theme: "system",
  avatarStyle: "initials",
  aiSuggestionsEnabled: false,
  aiConsentAccepted: false,
  filterDefaults: defaultFilterDefaults,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function isFilterDefaults(value: unknown): value is FilterDefaults {
  return (
    isRecord(value) &&
    isSavedPostFilters(value.posts) &&
    isSavedInboxFilters(value.inbox) &&
    isRecord(value.saved) &&
    typeof value.saved.posts === "boolean" &&
    typeof value.saved.inbox === "boolean"
  );
}

export function areFilterDefaultsEqual(left: FilterDefaults, right: FilterDefaults) {
  return JSON.stringify({
    posts: {
      platform: left.posts.platform,
      type: left.posts.type,
      date: left.posts.date,
      sort: left.posts.sort,
      unreadCommentsOnly: left.posts.unreadCommentsOnly,
    },
    inbox: {
      platform: left.inbox.platform,
      type: left.inbox.type,
      read: left.inbox.read,
      status: left.inbox.status,
      date: left.inbox.date,
      sort: left.inbox.sort,
    },
    saved: { posts: left.saved.posts, inbox: left.saved.inbox },
  }) === JSON.stringify({
    posts: {
      platform: right.posts.platform,
      type: right.posts.type,
      date: right.posts.date,
      sort: right.posts.sort,
      unreadCommentsOnly: right.posts.unreadCommentsOnly,
    },
    inbox: {
      platform: right.inbox.platform,
      type: right.inbox.type,
      read: right.inbox.read,
      status: right.inbox.status,
      date: right.inbox.date,
      sort: right.inbox.sort,
    },
    saved: { posts: right.saved.posts, inbox: right.saved.inbox },
  });
}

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
    theme: row.theme === "light" || row.theme === "dark" || row.theme === "system"
      ? row.theme
      : defaultAppSettings.theme,
    avatarStyle: row.avatar_style === "icon" || row.avatar_style === "colorful"
      ? row.avatar_style
      : "initials",
    aiSuggestionsEnabled: row.ai_suggestions_enabled === true,
    aiConsentAccepted: row.ai_consent_accepted === true,
    filterDefaults: isFilterDefaults(row.filter_defaults)
      ? row.filter_defaults
      : defaultFilterDefaults,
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
      settings.avatarStyle === "colorful") &&
    typeof settings.aiSuggestionsEnabled === "boolean" &&
    typeof settings.aiConsentAccepted === "boolean" &&
    isFilterDefaults(settings.filterDefaults)
  );
}

export function mergeAppSettings(
  current: AppSettings,
  patch: unknown,
): AppSettings | null {
  if (!isRecord(patch)) return null;
  const entries = Object.entries(patch);
  const allowed = new Set([
    "cacheEnabled",
    "cacheRetentionDays",
    "refreshIntervalMinutes",
    "itemsPerPage",
    "theme",
    "avatarStyle",
    "aiSuggestionsEnabled",
    "aiConsentAccepted",
    "filterDefaults",
  ]);
  if (entries.length === 0 || entries.some(([key]) => !allowed.has(key))) return null;
  let filterDefaults = current.filterDefaults;
  if (patch.filterDefaults !== undefined) {
    if (!isRecord(patch.filterDefaults)) return null;
    const filterDefaultEntries = Object.entries(patch.filterDefaults);
    if (
      filterDefaultEntries.length === 0 ||
      filterDefaultEntries.some(([key]) => key !== "posts" && key !== "inbox" && key !== "saved")
    ) return null;
    const posts = patch.filterDefaults.posts;
    const inbox = patch.filterDefaults.inbox;
    const saved = patch.filterDefaults.saved;
    if (posts !== undefined && !isSavedPostFilters(posts)) return null;
    if (inbox !== undefined && !isSavedInboxFilters(inbox)) return null;
    if (saved !== undefined) {
      if (!isRecord(saved)) return null;
      if (Object.entries(saved).some(([key, value]) =>
        (key !== "posts" && key !== "inbox") || typeof value !== "boolean"
      )) return null;
    }
    filterDefaults = {
      posts: posts ?? current.filterDefaults.posts,
      inbox: inbox ?? current.filterDefaults.inbox,
      saved: {
        posts: isRecord(saved) && typeof saved.posts === "boolean"
          ? saved.posts
          : current.filterDefaults.saved.posts,
        inbox: isRecord(saved) && typeof saved.inbox === "boolean"
          ? saved.inbox
          : current.filterDefaults.saved.inbox,
      },
    };
  }
  const merged = { ...current, ...patch, filterDefaults };
  return isAppSettings(merged) ? merged : null;
}
