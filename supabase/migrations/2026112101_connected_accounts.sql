create table if not exists public.connected_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  platform text not null check (platform in ('google', 'facebook')),
  provider_account_id text not null,
  access_token_encrypted text not null,
  refresh_token_encrypted text,
  expires_at bigint,
  scopes text[] not null default '{}',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, platform, provider_account_id)
);

create index if not exists connected_accounts_user_idx
  on public.connected_accounts (user_id);

alter table public.connected_accounts enable row level security;
