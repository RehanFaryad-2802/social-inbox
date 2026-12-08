begin;

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'post-media',
  'post-media',
  false,
  104857600,
  array['video/mp4', 'video/quicktime', 'image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set
  name = excluded.name,
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.publish_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  status text not null default 'waiting'
    check (status in ('waiting', 'running', 'completed', 'partial', 'failed')),
  common jsonb not null default '{}'::jsonb,
  media jsonb not null default '[]'::jsonb
    check (jsonb_typeof(media) = 'array'),
  created_at timestamptz not null default now()
);

create index if not exists publish_jobs_owner_created_idx
  on public.publish_jobs (user_id, created_at desc);

create table if not exists public.publish_targets (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.publish_jobs(id) on delete cascade,
  platform text not null check (platform in ('youtube', 'facebook', 'instagram', 'tiktok')),
  account_id text not null,
  settings jsonb not null default '{}'::jsonb,
  scheduled_at timestamptz,
  status text not null default 'waiting'
    check (status in ('waiting', 'scheduled', 'uploading', 'processing', 'published', 'failed')),
  external_id text,
  external_url text,
  error text,
  updated_at timestamptz not null default now(),
  unique (job_id, platform)
);

alter table public.publish_targets
  add column if not exists scheduled_at timestamptz;
alter table public.publish_targets
  drop constraint if exists publish_targets_status_check;
alter table public.publish_targets
  add constraint publish_targets_status_check
  check (status in ('waiting', 'scheduled', 'uploading', 'processing', 'published', 'published_privately', 'failed'));

create index if not exists publish_targets_job_status_idx
  on public.publish_targets (job_id, status);
create index if not exists publish_targets_scheduled_due_idx
  on public.publish_targets (scheduled_at)
  where status = 'scheduled';

create table if not exists public.publish_media_uploads (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  storage_path text not null unique,
  content_type text not null,
  file_name text not null,
  byte_size bigint not null check (byte_size > 0),
  file_role text not null default 'media' check (file_role in ('media', 'thumbnail')),
  job_id uuid references public.publish_jobs(id) on delete set null,
  expires_at timestamptz not null default (now() + interval '24 hours'),
  created_at timestamptz not null default now()
);

create index if not exists publish_media_uploads_expiry_idx
  on public.publish_media_uploads (expires_at);

create table if not exists public.publish_media_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  job_id uuid not null references public.publish_jobs(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists publish_media_tokens_expiry_idx
  on public.publish_media_tokens (expires_at);

alter table public.publish_jobs enable row level security;
alter table public.publish_targets enable row level security;
alter table public.publish_media_uploads enable row level security;
alter table public.publish_media_tokens enable row level security;

drop policy if exists publish_jobs_owner_all on public.publish_jobs;
create policy publish_jobs_owner_all
  on public.publish_jobs
  for all
  to authenticated
  using (user_id = coalesce(auth.jwt()->>'email', auth.uid()::text))
  with check (user_id = coalesce(auth.jwt()->>'email', auth.uid()::text));

drop policy if exists publish_targets_owner_all on public.publish_targets;
create policy publish_targets_owner_all
  on public.publish_targets
  for all
  to authenticated
  using (
    exists (
      select 1
      from public.publish_jobs job
      where job.id = job_id
        and job.user_id = coalesce(auth.jwt()->>'email', auth.uid()::text)
    )
  )
  with check (
    exists (
      select 1
      from public.publish_jobs job
      where job.id = job_id
        and job.user_id = coalesce(auth.jwt()->>'email', auth.uid()::text)
    )
  );

drop policy if exists publish_media_uploads_owner_all on public.publish_media_uploads;
create policy publish_media_uploads_owner_all
  on public.publish_media_uploads
  for all
  to authenticated
  using (user_id = coalesce(auth.jwt()->>'email', auth.uid()::text))
  with check (user_id = coalesce(auth.jwt()->>'email', auth.uid()::text));

drop policy if exists publish_media_tokens_owner_all on public.publish_media_tokens;
create policy publish_media_tokens_owner_all
  on public.publish_media_tokens
  for all
  to authenticated
  using (user_id = coalesce(auth.jwt()->>'email', auth.uid()::text))
  with check (user_id = coalesce(auth.jwt()->>'email', auth.uid()::text));

drop policy if exists post_media_owner_all on storage.objects;
create policy post_media_owner_all
  on storage.objects
  for all
  to authenticated
  using (
    bucket_id = 'post-media'
    and (storage.foldername(name))[1] = coalesce(auth.jwt()->>'email', auth.uid()::text)
  )
  with check (
    bucket_id = 'post-media'
    and (storage.foldername(name))[1] = coalesce(auth.jwt()->>'email', auth.uid()::text)
  );

revoke all on table public.publish_jobs from public, anon;
revoke all on table public.publish_targets from public, anon;
revoke all on table public.publish_media_uploads from public, anon;
revoke all on table public.publish_media_tokens from public, anon;
grant select, insert, update, delete on table public.publish_jobs to authenticated, service_role;
grant select, insert, update, delete on table public.publish_targets to authenticated, service_role;
grant select, insert, update, delete on table public.publish_media_uploads to authenticated, service_role;
grant select, insert, update, delete on table public.publish_media_tokens to authenticated, service_role;
alter table public.social_inbox_settings
  add column if not exists publish_dry_run boolean not null default false;

commit;
