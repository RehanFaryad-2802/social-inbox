alter table public.social_inbox_settings
  add column if not exists ai_style jsonb not null default
    '{"style":"friendly","emoji":"some","length":"short","language":"match","instructions":"","platformOverrides":{"youtube":"","facebook":"","instagram":"","gmail":""}}'::jsonb;
