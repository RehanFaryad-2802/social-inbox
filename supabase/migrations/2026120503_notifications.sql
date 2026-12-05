create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  platform text not null check (platform in ('youtube', 'facebook', 'instagram', 'tiktok', 'gmail')),
  message_id text not null,
  message_text text not null default '',
  sender_name text not null default '',
  conversation_id text not null,
  is_read boolean not null default false,
  created_at timestamptz not null default now(),
  unique (user_id, platform, message_id)
);

create index if not exists notifications_user_unread_created_idx
  on public.notifications (user_id, is_read, created_at desc);

alter table public.notifications enable row level security;

create policy "Users can read their own notifications"
  on public.notifications
  for select
  to authenticated
  using (
    user_id = auth.uid()::text
    or user_id = (auth.jwt() ->> 'email')
  );

create policy "Users can update their own notifications"
  on public.notifications
  for update
  to authenticated
  using (
    user_id = auth.uid()::text
    or user_id = (auth.jwt() ->> 'email')
  )
  with check (
    user_id = auth.uid()::text
    or user_id = (auth.jwt() ->> 'email')
  );
