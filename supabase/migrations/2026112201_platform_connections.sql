alter table public.connected_accounts
  drop constraint if exists connected_accounts_platform_check;

alter table public.connected_accounts
  add constraint connected_accounts_platform_check
  check (platform in ('google', 'facebook', 'instagram'));
