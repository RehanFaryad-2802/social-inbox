alter table public.social_inbox_settings
  add column if not exists ai_suggestions_enabled boolean not null default false,
  add column if not exists ai_consent_accepted boolean not null default false;

create table if not exists public.social_inbox_ai_suggestion_limits (
  user_id text primary key,
  window_started_at timestamptz not null,
  request_count smallint not null default 0 check (request_count between 0 and 10)
);

create table if not exists public.social_inbox_ai_suggestion_cache (
  user_id text not null,
  cache_key text not null,
  suggestions jsonb not null,
  needs_human boolean not null default false,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  primary key (user_id, cache_key)
);

create index if not exists social_inbox_ai_suggestion_cache_expiry_idx
  on public.social_inbox_ai_suggestion_cache (expires_at);

alter table public.social_inbox_ai_suggestion_limits enable row level security;
alter table public.social_inbox_ai_suggestion_cache enable row level security;

revoke all on table public.social_inbox_ai_suggestion_limits from public, anon, authenticated;
revoke all on table public.social_inbox_ai_suggestion_cache from public, anon, authenticated;
grant all on table public.social_inbox_ai_suggestion_limits to service_role;
grant all on table public.social_inbox_ai_suggestion_cache to service_role;

create or replace function public.consume_social_inbox_ai_suggestion(target_user_id text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  current_window timestamptz := date_trunc('hour', now() at time zone 'UTC') at time zone 'UTC';
  new_count smallint;
begin
  insert into public.social_inbox_ai_suggestion_limits (user_id, window_started_at, request_count)
  values (target_user_id, current_window, 1)
  on conflict (user_id) do update
    set window_started_at = case
          when public.social_inbox_ai_suggestion_limits.window_started_at < current_window
            then current_window
          else public.social_inbox_ai_suggestion_limits.window_started_at
        end,
        request_count = case
          when public.social_inbox_ai_suggestion_limits.window_started_at < current_window
            then 1
          else public.social_inbox_ai_suggestion_limits.request_count + 1
        end
    where public.social_inbox_ai_suggestion_limits.window_started_at < current_window
       or public.social_inbox_ai_suggestion_limits.request_count < 10
  returning request_count into new_count;

  return new_count is not null;
end;
$$;

revoke all on function public.consume_social_inbox_ai_suggestion(text) from public, anon, authenticated;
grant execute on function public.consume_social_inbox_ai_suggestion(text) to service_role;
