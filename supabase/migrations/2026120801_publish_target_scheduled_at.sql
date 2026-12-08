begin;

alter table public.publish_targets
  add column if not exists scheduled_at timestamptz;

create index if not exists publish_targets_scheduled_due_idx
  on public.publish_targets (scheduled_at)
  where status = 'scheduled';

notify pgrst, 'reload schema';

commit;
