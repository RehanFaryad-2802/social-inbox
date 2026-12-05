import type { NextRequest } from "next/server";
import { completeTikTokConnection } from "@/lib/tiktok-oauth";

export async function GET(request: NextRequest) {
  return completeTikTokConnection(request);
}
