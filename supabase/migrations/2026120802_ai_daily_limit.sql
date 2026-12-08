begin;

alter table public.social_inbox_ai_suggestion_limits
  alter column request_count type integer using request_count::integer;

alter table public.social_inbox_ai_suggestion_limits
  drop constraint if exists social_inbox_ai_suggestion_limits_request_count_check;

alter table public.social_inbox_ai_suggestion_limits
  add constraint social_inbox_ai_suggestion_limits_request_count_check
  check (request_count >= 0);

drop function if exists public.consume_social_inbox_ai_suggestion(text);

create or replace function public.consume_social_inbox_ai_daily_limit(
  target_user_id text,
  daily_limit integer
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  current_day timestamptz := date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
  new_count integer;
begin
  if daily_limit < 1 then
    raise exception 'daily_limit must be positive';
  end if;

  insert into public.social_inbox_ai_suggestion_limits (user_id, window_started_at, request_count)
  values (target_user_id, current_day, 1)
  on conflict (user_id) do update
    set window_started_at = case
          when public.social_inbox_ai_suggestion_limits.window_started_at < current_day
            then current_day
          else public.social_inbox_ai_suggestion_limits.window_started_at
        end,
        request_count = case
          when public.social_inbox_ai_suggestion_limits.window_started_at < current_day
            then 1
          else public.social_inbox_ai_suggestion_limits.request_count + 1
        end
    where public.social_inbox_ai_suggestion_limits.window_started_at < current_day
       or public.social_inbox_ai_suggestion_limits.request_count < daily_limit
  returning request_count into new_count;

  return new_count is not null;
end;
$$;

revoke all on function public.consume_social_inbox_ai_daily_limit(text, integer) from public, anon, authenticated;
grant execute on function public.consume_social_inbox_ai_daily_limit(text, integer) to service_role;

commit;
