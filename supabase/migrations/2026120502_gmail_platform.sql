alter table public.connected_accounts
  drop constraint if exists connected_accounts_platform_check;

alter table public.connected_accounts
  add constraint connected_accounts_platform_check
  check (platform in ('google', 'facebook', 'instagram', 'tiktok', 'gmail'));

alter table public.social_inbox_cache_items
  drop constraint if exists social_inbox_cache_items_platform_check;

alter table public.social_inbox_cache_items
  add constraint social_inbox_cache_items_platform_check
  check (platform in ('youtube', 'facebook', 'instagram', 'tiktok', 'gmail'));

alter table public.social_inbox_cache_sync
  drop constraint if exists social_inbox_cache_sync_platform_check;

alter table public.social_inbox_cache_sync
  add constraint social_inbox_cache_sync_platform_check
  check (platform in ('youtube', 'facebook', 'instagram', 'tiktok', 'gmail'));

alter table public.inbox_message_state
  drop constraint if exists inbox_message_state_platform_check;

alter table public.inbox_message_state
  add constraint inbox_message_state_platform_check
  check (platform in ('youtube', 'facebook', 'instagram', 'tiktok', 'gmail'));
