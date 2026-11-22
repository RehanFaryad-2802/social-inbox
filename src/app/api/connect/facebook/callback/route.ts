import type { NextRequest } from "next/server";
import { completeOAuthConnection } from "@/lib/oauth-connect";

export async function GET(request: NextRequest) {
  return completeOAuthConnection(request, "facebook");
}
