alter table public.inbox_message_state
  add column if not exists is_done boolean not null default false,
  add column if not exists is_starred boolean not null default false,
  add column if not exists is_replied boolean not null default false;
