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

## Instagram connection setup

Instagram connects through the existing Facebook Login flow. Link your Instagram professional account to the Facebook Page you manage, and grant the app the requested Page and Instagram permissions. Register both OAuth redirect URIs in the Meta app dashboard:

```text
http://localhost:3000/api/connect/facebook/callback
https://social-inbox-ashen.vercel.app/api/connect/facebook/callback
```

Instagram uses the existing `FACEBOOK_APP_ID` and `FACEBOOK_APP_SECRET`; no separate Instagram app credentials are required. Facebook Login requests `pages_show_list`, `pages_read_engagement`, `pages_manage_metadata`, `pages_messaging`, `instagram_basic`, `instagram_manage_comments`, `instagram_manage_messages`, and `business_management`, along with the existing Page comment permissions. The callback reads `instagram_business_account` from accessible Pages and stores the linked account using the encrypted Facebook token.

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
