import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { getAccounts } from "@/lib/platforms/accounts";
import { platforms } from "@/lib/platforms/index";
import type { InboxMessage, PlatformName } from "@/lib/platforms/types";

type PlatformError = {
  platform: PlatformName;
  message: string;
};

function simpleError(error: unknown) {
  if (error instanceof Error) return error.message;
  return "This account could not be loaded.";
}

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  const userId = session.user.id;
  const messages: InboxMessage[] = [];
  const errors: PlatformError[] = [];
  const connected: PlatformName[] = [];

  const jobs: Array<{
    platform: PlatformName;
    accountPlatform: "google" | "facebook" | "instagram";
  }> = [
    { platform: "youtube", accountPlatform: "google" },
    { platform: "facebook", accountPlatform: "facebook" },
    { platform: "instagram", accountPlatform: "instagram" },
  ];

  await Promise.all(
    jobs.map(async ({ platform, accountPlatform }) => {
      try {
        const accounts = await getAccounts(userId, accountPlatform);

        for (const account of accounts) {
          const accountMessages = await platforms[platform].fetchMessages(account);
          messages.push(...accountMessages);
        }
        if (accounts.length > 0) connected.push(platform);
      } catch (error) {
        errors.push({
          platform,
          message: simpleError(error),
        });
      }
    }),
  );

  messages.sort((a, b) => {
    const aTime = Date.parse(a.time) || 0;
    const bTime = Date.parse(b.time) || 0;
    return bTime - aTime;
  });

  return NextResponse.json(
    {
      messages,
      connected: [...new Set(connected)],
      errors,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
