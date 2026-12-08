export type CreatePlatform = "youtube" | "facebook" | "instagram" | "tiktok";
export type CreateMediaType = "video" | "images" | "text";

export type CreatePlatformConfig = {
  name: string;
  connectHref: string;
  capabilities: {
    video: boolean;
    imageMimeTypes: readonly string[];
    text: boolean;
  };
  limits: {
    title?: number;
    photoTitle?: number;
    videoTitle?: number | null;
    thumbnailBytes?: number;
    movieThumbnailBytes?: number;
    photoBytes?: number;
    videoBytes?: number;
    photoCount?: number;
    imageMaxLongEdge?: number;
    minimumVideoSeconds?: number;
    maximumVideoSeconds?: number;
    description?: number;
    photoDescription?: number;
    tagsTotal?: number;
    tag?: number;
    caption?: number;
    hashtags?: number;
    altText?: number;
  };
  sources: readonly string[];
};

const commonImageTypes = ["image/jpeg", "image/png"] as const;
const acceptedImageTypes = ["image/jpeg", "image/png", "image/webp"] as const;

export const createPlatforms: Record<CreatePlatform, CreatePlatformConfig> = {
  // https://developers.google.com/youtube/data/reference/rest/v3/videos
  // https://developers.google.com/youtube/data/reference/rest/v3/videos/insert
  // https://developers.google.com/youtube/data/reference/rest/v3/thumbnails/set
  youtube: {
    name: "YouTube",
    connectHref: "/api/connect/google",
    capabilities: { video: true, imageMimeTypes: [], text: false },
    limits: {
      title: 100,
      description: 5000,
      tagsTotal: 500,
      tag: 100,
      thumbnailBytes: 50 * 1024 * 1024,
      movieThumbnailBytes: 2 * 1024 * 1024,
    },
    sources: [
      "https://developers.google.com/youtube/data/reference/rest/v3/videos",
      "https://developers.google.com/youtube/data/reference/rest/v3/videos/insert",
      "https://developers.google.com/youtube/data/reference/rest/v3/thumbnails/set",
    ],
  },
  // https://developers.facebook.com/docs/graph-api/reference/page/feed/
  // https://developers.facebook.com/docs/graph-api/reference/page/photos/
  // https://developers.facebook.com/documentation/video-api/guides/publishing
  facebook: {
    name: "Facebook Page",
    connectHref: "/api/connect/facebook",
    capabilities: { video: true, imageMimeTypes: commonImageTypes, text: true },
    limits: {
      description: 63206,
      videoTitle: 255,
      photoBytes: 10 * 1024 * 1024,
    },
    sources: [
      "https://developers.facebook.com/docs/graph-api/reference/page/feed/",
      "https://developers.facebook.com/documentation/video-api/guides/publishing",
    ],
  },
  // https://developers.facebook.com/documentation/instagram-platform/content-publishing
  // https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media
  instagram: {
    name: "Instagram",
    connectHref: "/api/connect/facebook",
    capabilities: { video: true, imageMimeTypes: ["image/jpeg"], text: false },
    limits: {
      caption: 2200,
      hashtags: 30,
      altText: 1000,
      photoBytes: 8 * 1024 * 1024,
      photoCount: 20,
      videoBytes: 300 * 1024 * 1024,
      minimumVideoSeconds: 3,
      maximumVideoSeconds: 15 * 60,
    },
    sources: [
      "https://developers.facebook.com/documentation/instagram-platform/content-publishing",
      "https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media",
    ],
  },
  // https://developers.tiktok.com/doc/content-posting-api-reference-video-post/
  // https://developers.tiktok.com/doc/content-posting-api-reference-photo-post
  tiktok: {
    name: "TikTok",
    connectHref: "/api/connect/tiktok",
    capabilities: { video: true, imageMimeTypes: acceptedImageTypes, text: false },
    limits: {
      title: 2200,
      videoTitle: 2200,
      photoTitle: 90,
      description: 2200,
      photoDescription: 4000,
      caption: 2200,
      videoBytes: 4 * 1024 * 1024 * 1024,
      photoBytes: 20 * 1024 * 1024,
      photoCount: 35,
      imageMaxLongEdge: 1920,
    },
    sources: [
      "https://developers.tiktok.com/doc/content-posting-api-reference-video-post/",
      "https://developers.tiktok.com/doc/content-posting-api-reference-photo-post",
    ],
  },
};

export function supportsCreateMedia(platform: CreatePlatform, mediaType: CreateMediaType) {
  const capabilities = createPlatforms[platform].capabilities;
  if (mediaType === "text") return capabilities.text;
  if (mediaType === "video") return capabilities.video;
  return capabilities.imageMimeTypes.length > 0;
}

export function supportsImageMimeType(platform: CreatePlatform, mimeType: string) {
  return createPlatforms[platform].capabilities.imageMimeTypes.includes(mimeType);
}

export const createPlatformNames = Object.keys(createPlatforms) as CreatePlatform[];
