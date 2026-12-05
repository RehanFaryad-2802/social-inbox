import type { PlatformName } from "@/lib/platforms/types";

export default function PlatformIcon({
  platform,
  className = "h-4 w-4",
}: {
  platform: PlatformName;
  className?: string;
}) {
  if (platform === "youtube") {
    return (
      <span className={`${className} inline-flex items-center justify-center rounded-sm bg-red-600 text-[8px] font-bold text-white`}>
        YT
      </span>
    );
  }
  if (platform === "instagram") {
    return (
      <span className={`${className} inline-flex items-center justify-center rounded-md bg-gradient-to-br from-purple-600 via-pink-500 to-orange-400 text-[9px] font-bold text-white`}>
        IG
      </span>
    );
  }
  if (platform === "tiktok") {
    return (
      <span className={`${className} inline-flex items-center justify-center rounded-full bg-slate-950 text-[7px] font-bold text-white`}>
        TT
      </span>
    );
  }
  if (platform === "gmail") {
    return (
      <span className={`${className} inline-flex items-center justify-center rounded-full bg-red-600 text-[9px] font-bold text-white`}>
        G
      </span>
    );
  }
  return (
    <span className={`${className} inline-flex items-center justify-center rounded-full bg-blue-600 text-[10px] font-bold text-white`}>
      f
    </span>
  );
}
