create table if not exists public.social_inbox_cache_items (
  user_id text not null,
  platform text not null check (platform in ('youtube', 'facebook', 'instagram')),
  entity_type text not null check (entity_type in ('posts', 'comments', 'dms')),
  item_id text not null,
  parent_id text,
  sort_time timestamptz not null default now(),
  payload_encrypted text not null,
  last_synced_at timestamptz not null default now(),
  expires_at timestamptz not null default now(),
  primary key (user_id, platform, entity_type, item_id)
);

create index if not exists social_inbox_cache_items_page_idx
  on public.social_inbox_cache_items (user_id, entity_type, platform, sort_time desc, item_id);

create index if not exists social_inbox_cache_items_expiry_idx
  on public.social_inbox_cache_items (expires_at);

create table if not exists public.social_inbox_cache_sync (
  user_id text not null,
  platform text not null check (platform in ('youtube', 'facebook', 'instagram')),
  entity_type text not null check (entity_type in ('posts', 'comments', 'dms')),
  cursor_encrypted text,
  last_synced_at timestamptz not null default now(),
  expires_at timestamptz not null default now(),
  refreshing_until timestamptz,
  primary key (user_id, platform, entity_type)
);

create index if not exists social_inbox_cache_sync_expiry_idx
  on public.social_inbox_cache_sync (expires_at);

create table if not exists public.social_inbox_settings (
  user_id text primary key,
  cache_enabled boolean not null default true,
  cache_retention_days smallint not null default 7
    check (cache_retention_days in (0, 1, 7, 30)),
  refresh_interval_minutes smallint not null default 5
    check (refresh_interval_minutes in (0, 1, 5, 15)),
  items_per_page smallint not null default 20
    check (items_per_page in (20, 50, 100)),
  theme text not null default 'system'
    check (theme in ('light', 'dark', 'system')),
  avatar_style text not null default 'initials'
    check (avatar_style in ('initials', 'icon', 'colorful')),
  updated_at timestamptz not null default now()
);

alter table public.social_inbox_cache_items enable row level security;
alter table public.social_inbox_cache_sync enable row level security;
alter table public.social_inbox_settings enable row level security;

create or replace function public.set_social_cache_expiry(
  target_user_id text,
  retention_days integer
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if retention_days not in (0, 1, 7, 30) then
    raise exception 'Unsupported cache retention period.';
  end if;

  update public.social_inbox_cache_items
  set expires_at = case
    when retention_days = 0 then 'infinity'::timestamptz
    else last_synced_at + make_interval(days => retention_days)
  end
  where user_id = target_user_id;

  update public.social_inbox_cache_sync
  set expires_at = case
    when retention_days = 0 then 'infinity'::timestamptz
    else last_synced_at + make_interval(days => retention_days)
  end
  where user_id = target_user_id;
end;
$$;

revoke all on function public.set_social_cache_expiry(text, integer) from public, anon, authenticated;
grant execute on function public.set_social_cache_expiry(text, integer) to service_role;

create or replace function public.social_inbox_cache_stats(target_user_id text)
returns table(item_count bigint, byte_count bigint)
language sql
security definer
set search_path = public
as $$
  select
    count(*)::bigint,
    coalesce(sum(octet_length(payload_encrypted)), 0)::bigint
  from public.social_inbox_cache_items
  where user_id = target_user_id;
$$;

revoke all on function public.social_inbox_cache_stats(text) from public, anon, authenticated;
grant execute on function public.social_inbox_cache_stats(text) to service_role;
