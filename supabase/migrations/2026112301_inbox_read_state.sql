create table if not exists public.inbox_message_state (
  user_id text not null,
  platform text not null check (platform in ('youtube', 'facebook', 'instagram')),
  message_id text not null,
  is_read boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, platform, message_id)
);

create index if not exists inbox_message_state_user_idx
  on public.inbox_message_state (user_id);

alter table public.inbox_message_state enable row level security;
