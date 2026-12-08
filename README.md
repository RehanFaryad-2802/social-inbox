This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

## Publishing setup

Real publishing is available for YouTube videos, Facebook Pages, Instagram professional accounts linked to a Page, and TikTok Direct Post. Apply `supabase/publish_jobs.sql` in the Supabase SQL editor before using it. It creates the private `post-media` bucket and publishing tables/policies. Keep `SUPABASE_SERVICE_ROLE_KEY` server-only, and set `NEXTAUTH_URL` to the public HTTPS origin that serves `/api/media/<token>`; TikTok must be able to fetch that URL without redirects. There are no additional environment variables for these publishers.

Connect each platform again after adding permissions so the app receives the new scopes:

- **Meta / Facebook and Instagram:** Add `pages_show_list`, `pages_manage_posts`, `pages_read_engagement`, `instagram_basic`, and `instagram_content_publish` to the Meta app. The Facebook account must have a Page task that permits creating content, and the Instagram account must be Professional and linked to that Page. In Development mode, add the Facebook account as an app administrator, developer, or tester and give it access to the test Page and Instagram account. Request Advanced Access and complete Meta App Review before enabling these permissions for people outside the app roles.
- **Google / YouTube:** Enable the YouTube Data API v3 and request the `youtube.upload` scope. For an External OAuth consent screen in Testing, add each Google account that will connect as a test user. Move the consent screen to production and complete any Google verification required for the audience before general access.
- **TikTok:** Enable Login Kit and the `user.info.basic`, `user.info.stats`, and `video.publish` scopes. `user.info.stats` is used for follower and account-like totals on Analytics. Add each account that will connect as an app tester while the app is in Development mode. Verify the production HTTPS domain or URL prefix used by `NEXTAUTH_URL` in the TikTok Developer Portal; the media endpoint must be publicly reachable by TikTok. Direct Post requires TikTok app audit for public visibility. Until audited, TikTok may require the post to be private; the app reports that outcome as **Published privately** and never presents it as public.

The TikTok creator settings are loaded from `creator_info/query` when the Create page opens; privacy choices and the video-duration limit therefore reflect the connected account. TikTok requires explicit posting consent for every post. The post form sends media directly to the private Supabase bucket, then platforms fetch it from the temporary first-party media URL. Media is retained until publishing finishes or its expiry (scheduled time plus 24 hours); expired uploads are swept by the daily Vercel cleanup cron, and temporary URL tokens expire after one hour.

YouTube and Facebook Page scheduled posts are uploaded immediately and scheduled with their platform APIs; YouTube is uploaded as private with `publishAt`, and Facebook uses `published=false` with `scheduled_publish_time`. For Instagram and TikTok, GitHub Actions dispatches due posts to `/api/cron/dispatch` every five minutes, so they can be a few minutes late. The target runner atomically claims each due target so overlapping dispatches do not start it twice. Add these repository Actions secrets under **Settings → Secrets and variables → Actions**:

- `APP_URL`: the public HTTPS app origin, for example `https://social-inbox-ashen.vercel.app` (no path; use the same origin as `NEXTAUTH_URL`).
- `CRON_SECRET`: the same secret configured in the app's Vercel environment.

Enable GitHub Actions for the repository. Vercel Cron is used only for the daily cache/media cleanup, so this scheduler works with the Hobby plan. The Create page accepts schedules from 5 minutes to 30 days ahead (Facebook requires at least 10 minutes), using the browser's local time zone.

If an existing deployment reports that `scheduled_at` is missing from the `publish_targets` schema cache, apply `supabase/migrations/2026120801_publish_target_scheduled_at.sql` in the Supabase SQL editor. It adds the column and asks PostgREST to reload its schema.

## Instagram connection setup

Instagram connects through the existing Facebook Login flow. Link your Instagram professional account to the Facebook Page you manage, and grant the app the requested Page and Instagram permissions. Register both OAuth redirect URIs in the Meta app dashboard:

```text
http://localhost:3000/api/connect/facebook/callback
https://social-inbox-ashen.vercel.app/api/connect/facebook/callback
```

Instagram uses the existing `FACEBOOK_APP_ID` and `FACEBOOK_APP_SECRET`; no separate Instagram app credentials are required. Facebook Login requests `pages_show_list`, `pages_read_engagement`, `pages_manage_metadata`, `pages_messaging`, `instagram_basic`, `instagram_manage_comments`, `instagram_manage_messages`, and `business_management`, along with the existing Page comment permissions. The callback reads `instagram_business_account` from accessible Pages and stores the linked account using the encrypted Facebook token.

## Gmail connection setup

Enable the Gmail API in the Google Cloud project, configure the OAuth consent screen to allow the `https://www.googleapis.com/auth/gmail.modify` scope, and use the existing `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Register the existing Google callback URI:

```text
http://localhost:3000/api/connect/google/callback
https://social-inbox-ashen.vercel.app/api/connect/google/callback
```

Connect Gmail from Profile → Connected accounts. Apply the `2026120502_gmail_platform.sql` migration before connecting; it updates the connected-account, inbox-cache, and message-state platform constraints while retaining TikTok.

Inbox notifications are stored in Supabase. Apply `supabase/migrations/2026120503_notifications.sql` before using the notification bell; notifications are deduplicated by user, platform, and message ID.

## TikTok connection setup

Set `TIKTOK_CLIENT_KEY` and `TIKTOK_CLIENT_SECRET`, enable Login Kit and the `user.info.basic`, `user.info.stats`, `video.list`, and `video.publish` scopes in the TikTok developer portal, and register these static redirect URIs:

```text
https://social-inbox-ashen.vercel.app/api/connect/tiktok/callback
```

TikTok requires HTTPS redirect URIs, so local development needs an HTTPS tunnel; set `NEXTAUTH_URL` to that tunnel and register the matching callback URI. Apply the `2026120501_tiktok_platform.sql` migration before connecting TikTok. TikTok video posts are supported; comments and direct messages are not.

## Analytics

The Analytics page combines follower/subscriber totals from connected accounts with engagement counts from the latest cached posts. YouTube and TikTok provide per-post view counts through their current integrations. Facebook and Instagram currently provide follower and engagement counts; retrieving their post view/reach insights requires additional Meta Insights permissions and app review. Audience totals across platforms may include people who follow more than one account, and post totals are limited to the most recently cached items rather than a complete lifetime report.

## Optional AI reply suggestions

AI reply and post suggestions are off by default and drafts only; they are never sent automatically. Apply `supabase/migrations/2026120602_ai_reply_suggestions.sql`, `supabase/migrations/2026120802_ai_daily_limit.sql`, and run `supabase/ai_style.sql` before enabling them. Configure these server-only environment variables:

```text
AI_PROVIDER=gemini
AI_API_KEY=
AI_MODEL=gemini-3.1-flash-lite
AI_FALLBACK_MODEL=
AI_DAILY_LIMIT=100
```

`AI_PROVIDER` supports `gemini` and `anthropic`. Gemini is the default provider and uses the Gemini API key in a request header. Set `AI_MODEL` to the model you want to use; if omitted, Gemini defaults to `gemini-3.1-flash-lite` and Anthropic defaults to `claude-haiku-4-5-20251001`. `AI_FALLBACK_MODEL` is optional and is tried once after the primary model exhausts its retries for a timeout, HTTP 429, or HTTP 503. `AI_DAILY_LIMIT` caps provider-backed AI reply and post suggestions per user per UTC day; it defaults to 100. Cache hits do not consume the cap. For Anthropic, set `AI_API_KEY` to an Anthropic API key. Do not expose these values to client-side code.

Before the first use, the account owner must enable AI reply suggestions and accept the consent notice. Sanitized conversation text and saved style preferences are sent to the configured provider only when the owner requests a draft. On Gemini's free tier, Google may use the submitted content to improve its products; do not use suggestions on private or sensitive conversations. Temporary provider timeouts, HTTP 429s, and HTTP 503s are retried twice with backoff before the optional fallback model is tried. Generated replies are cached for 10 minutes. Settings includes AI reply style preferences and a preview that sends only a made-up YouTube comment and the style being tested.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
