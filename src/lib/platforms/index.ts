import type { PlatformAdapter, PlatformName } from "@/lib/platforms/types";
import { youtube } from "@/lib/platforms/youtube";
import { facebook } from "@/lib/platforms/facebook";
import { instagram } from "@/lib/platforms/instagram";

export const platforms: Record<PlatformName, PlatformAdapter> = {
  youtube,
  facebook,
  instagram,
};
