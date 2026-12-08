import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { getAccounts } from "@/lib/platforms/accounts";
import { listFacebookPages } from "@/lib/platforms/facebook";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  try {
    const accounts = await getAccounts(session.user.id, "facebook");
    const account = accounts[0];
    const pages = account ? await listFacebookPages(account) : [];
    return NextResponse.json({ pages }, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not load Facebook Pages.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
