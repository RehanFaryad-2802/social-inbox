import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { deleteConnectedAccount } from "@/lib/connected-accounts";
import { getAccounts } from "@/lib/platforms/accounts";

const connectionPlatforms = ["youtube", "facebook", "instagram"] as const;
type ConnectionPlatform = (typeof connectionPlatforms)[number];

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }
  const userId = session.user.id;

  const accountPlatform: Record<ConnectionPlatform, "google" | "facebook" | "instagram"> = {
    youtube: "google",
    facebook: "facebook",
    instagram: "instagram",
  };
  const results = await Promise.all(
    connectionPlatforms.map(async (platform) => {
      try {
        const accounts = await getAccounts(userId, accountPlatform[platform]);
        const account = accounts[0];
        return {
          platform,
          connected: Boolean(account),
          accountName:
            typeof account?.metadata.accountName === "string"
              ? account.metadata.accountName
              : platform === "youtube"
                ? "YouTube account"
                : platform === "facebook"
                  ? "Facebook account"
                  : "Instagram account",
        };
      } catch (error) {
        return {
          platform,
          connected: false,
          accountName: "",
          error: error instanceof Error ? error.message : "Could not load this connection.",
        };
      }
    }),
  );

  return NextResponse.json({ connections: results }, { headers: { "Cache-Control": "no-store" } });
}

export async function DELETE(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  let body: { platform?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Choose a platform to disconnect." }, { status: 400 });
  }

  if (!body.platform || !connectionPlatforms.includes(body.platform as ConnectionPlatform)) {
    return NextResponse.json({ error: "That platform is not supported." }, { status: 400 });
  }

  const accountPlatform =
    body.platform === "youtube"
      ? "google"
      : (body.platform as "facebook" | "instagram");

  try {
    await deleteConnectedAccount(session.user.id, accountPlatform);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not disconnect this platform." },
      { status: 500 },
    );
  }
}
