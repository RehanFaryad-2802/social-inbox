import type { NextRequest } from "next/server";
import { beginTikTokConnection } from "@/lib/tiktok-oauth";

export async function GET(request: NextRequest) {
  return beginTikTokConnection(request);
}
