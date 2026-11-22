import type { NextRequest } from "next/server";
import { beginOAuthConnection } from "@/lib/oauth-connect";

export async function GET(request: NextRequest) {
  return beginOAuthConnection(request, "facebook");
}
