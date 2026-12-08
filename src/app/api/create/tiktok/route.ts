import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { getAccounts } from "@/lib/platforms/accounts";
import { getTikTokAccessToken, TikTokReconnectRequiredError } from "@/lib/tiktok-token";

type CreatorInfoResponse = {
  data?: {
    creator_username?: string;
    creator_nickname?: string;
    privacy_level_options?: string[];
    comment_disabled?: boolean;
    duet_disabled?: boolean;
    stitch_disabled?: boolean;
    max_video_post_duration_sec?: number;
  };
  error?: { code?: string; message?: string; log_id?: string };
};

const creatorInfoUrl = "https://open.tiktokapis.com/v2/post/publish/creator_info/query/";
const privacyLevels = [
  "PUBLIC_TO_EVERYONE",
  "MUTUAL_FOLLOW_FRIENDS",
  "FOLLOWER_OF_CREATOR",
  "SELF_ONLY",
] as const;

function isTikTokPrivacy(value: string): value is (typeof privacyLevels)[number] {
  return privacyLevels.includes(value as (typeof privacyLevels)[number]);
}

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  try {
    const accounts = await getAccounts(session.user.id, "tiktok");
    const account = accounts[0];
    if (!account) {
      return NextResponse.json({ error: "Connect TikTok before loading creator options." }, { status: 404 });
    }
    if (!account.scopes.includes("video.publish")) {
      return NextResponse.json({
        error: "Reconnect TikTok and grant the video.publish permission.",
        reconnectUrl: "/api/connect/tiktok",
      }, { status: 403 });
    }
    const accessToken = await getTikTokAccessToken(account);
    const response = await fetch(creatorInfoUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json; charset=UTF-8",
      },
      body: "{}",
      cache: "no-store",
    });
    let result: CreatorInfoResponse;
    try {
      result = await response.json() as CreatorInfoResponse;
    } catch {
      return NextResponse.json({ error: `TikTok creator info returned invalid JSON (HTTP ${response.status}).` }, { status: 502 });
    }
    if (!response.ok || (result.error?.code && result.error.code !== "ok")) {
      const code = result.error?.code ?? "";
      const reconnect = response.status === 401 || code === "access_token_invalid" || code === "scope_not_authorized";
      return NextResponse.json({
        error: reconnect
          ? "Reconnect TikTok to load creator options."
          : "Could not load TikTok creator options.",
        details: `${code ? `${code}: ` : ""}${result.error?.message || `TikTok returned HTTP ${response.status}.`}`,
        ...(reconnect ? { reconnectUrl: "/api/connect/tiktok" } : {}),
      }, { status: reconnect ? 403 : 502 });
    }
    const data = result.data;
    if (
      !data ||
      typeof data.creator_username !== "string" ||
      !Array.isArray(data.privacy_level_options) ||
      !data.privacy_level_options.every((option) => typeof option === "string") ||
      data.privacy_level_options.filter(isTikTokPrivacy).length === 0
    ) {
      return NextResponse.json({ error: "TikTok returned incomplete creator options." }, { status: 502 });
    }
    return NextResponse.json({
      creator: {
        username: data.creator_username,
        nickname: typeof data.creator_nickname === "string" ? data.creator_nickname : data.creator_username,
        privacyLevelOptions: data.privacy_level_options.filter(isTikTokPrivacy),
        commentDisabled: data.comment_disabled === true,
        duetDisabled: data.duet_disabled === true,
        stitchDisabled: data.stitch_disabled === true,
        maxVideoPostDurationSeconds: typeof data.max_video_post_duration_sec === "number" &&
          Number.isFinite(data.max_video_post_duration_sec) &&
          data.max_video_post_duration_sec > 0
          ? data.max_video_post_duration_sec
          : null,
      },
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const reconnect = error instanceof TikTokReconnectRequiredError;
    return NextResponse.json({
      error: reconnect ? "Reconnect TikTok to load creator options." : "Could not load TikTok creator options.",
      details: error instanceof Error ? error.message : "The creator information request failed.",
      ...(reconnect ? { reconnectUrl: "/api/connect/tiktok" } : {}),
    }, { status: reconnect ? 403 : 502 });
  }
}
