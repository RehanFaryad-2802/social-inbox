import type { NextAuthOptions } from "next-auth";
import GoogleProvider from "next-auth/providers/google";
import FacebookProvider from "next-auth/providers/facebook";
import { saveConnectedAccount } from "@/lib/connected-accounts";

const metaGraphVersion = process.env.META_GRAPH_VERSION || "v23.0";

export const authOptions: NextAuthOptions = {
  secret: process.env.NEXTAUTH_SECRET,
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID ?? "",
      clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
      authorization: {
        params: {
          scope:
            "openid email profile https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.force-ssl",
          access_type: "offline",
          prompt: "consent",
          include_granted_scopes: "true",
        },
      },
    }),
    FacebookProvider({
      clientId: process.env.FACEBOOK_APP_ID ?? "",
      clientSecret: process.env.FACEBOOK_APP_SECRET ?? "",
      authorization: {
        url: `https://www.facebook.com/${metaGraphVersion}/dialog/oauth`,
        params: {
          scope: [
            "pages_show_list",
            "pages_manage_posts",
            "pages_read_engagement",
            "pages_read_user_content",
            "pages_manage_engagement",
            "pages_manage_metadata",
            "pages_messaging",
            "instagram_basic",
            "instagram_content_publish",
            "instagram_manage_comments",
            "instagram_manage_messages",
          ].join(","),
        },
      },
      token: {
        url: `https://graph.facebook.com/${metaGraphVersion}/oauth/access_token`,
      },
      userinfo: {
        url: `https://graph.facebook.com/${metaGraphVersion}/me`,
        params: { fields: "id,name,email,picture" },
      },
    }),
  ],
  callbacks: {
    async signIn({ user, account }) {
      if (!account?.access_token) return true;

      await saveConnectedAccount({
        userId: user.email || account.providerAccountId,
        platform: account.provider === "google" ? "google" : "facebook",
        providerAccountId: account.providerAccountId,
        accessToken: account.access_token,
        refreshToken: account.refresh_token,
        expiresAt: account.expires_at,
        scopes: account.scope?.split(/[\s,]+/).filter(Boolean),
      });
      return true;
    },
    async jwt({ token, user }) {
      if (user?.email) token.sub = user.email;
      return token;
    },
    async session({ session, token }) {
      if (session.user) session.user.id = token.sub;
      return session;
    },
  },
};
