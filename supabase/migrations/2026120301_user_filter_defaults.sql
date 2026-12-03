alter table public.social_inbox_settings
  add column if not exists filter_defaults jsonb not null
    default '{
      "posts": {
        "platform": "all",
        "type": "all",
        "date": "all",
        "sort": "newest",
        "unreadCommentsOnly": false
      },
      "inbox": {
        "platform": "all",
        "type": "dm",
        "read": "all",
        "status": "inbox",
        "date": "all",
        "sort": "newest"
      },
      "saved": {
        "posts": false,
        "inbox": false
      }
    }'::jsonb;
