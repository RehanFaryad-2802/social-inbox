create table if not exists public.saved_replies (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  text text not null check (char_length(text) between 1 and 500),
  created_at timestamptz not null default now()
);

create index if not exists saved_replies_user_created_idx
  on public.saved_replies (user_id, created_at);

alter table public.saved_replies enable row level security;
