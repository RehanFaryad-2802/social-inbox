"use client";

import Link from "next/link";
import {
  AlertCircle,
  Check,
  ChevronDown,
  Clock3,
  FileImage,
  FileVideo2,
  ImagePlus,
  LoaderCircle,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import {
  createPlatformNames,
  createPlatforms,
  supportsCreateMedia,
  supportsImageMimeType,
  type CreateMediaType,
  type CreatePlatform,
} from "@/lib/upload/platforms";
import { uploadLimits } from "@/lib/upload/limits";

type InfoField = "title" | "description" | "tags";
type TikTokPrivacy = "PUBLIC_TO_EVERYONE" | "MUTUAL_FOLLOW_FRIENDS" | "FOLLOWER_OF_CREATOR" | "SELF_ONLY";
type PlatformOverrides = Partial<Record<
  CreatePlatform,
  Partial<Record<InfoField, string | string[]>>
>>;

type CreateForm = {
  common: { title: string; description: string; tags: string[]; notes: string; pendingTag: string };
  overrides: PlatformOverrides;
  schedule: Record<CreatePlatform, string>;
  youtube: {
    category: string;
    visibility: "public" | "unlisted" | "private";
    madeForKids: boolean | null;
    playlist: string;
  };
  facebook: { pageId: string };
  instagram: { coverFrame: string; altText: string };
  tiktok: {
    privacy: TikTokPrivacy;
    allowComments: boolean;
    allowDuet: boolean;
    allowStitch: boolean;
    brandContent: boolean;
    ownBrandContent: boolean;
    consent: boolean;
  };
};

type UploadState = {
  status: "idle" | "pending" | "uploading" | "uploaded" | "failed";
  progress: number;
  path?: string;
  error?: string;
};

type MediaItem = {
  id: string;
  file: File;
  url: string;
  type: "video" | "image";
  width: number | null;
  height: number | null;
  duration: number | null;
  metadataReady: boolean;
  upload: UploadState;
};

type Connection = {
  platform: string;
  connected: boolean;
  status?: string;
  publishingReady?: boolean;
  publishingMessage?: string;
  accountName?: string;
};

type FacebookPage = { id: string; name: string };
type TikTokCreatorInfo = {
  username: string;
  nickname: string;
  privacyLevelOptions: TikTokPrivacy[];
  commentDisabled: boolean;
  duetDisabled: boolean;
  stitchDisabled: boolean;
  maxVideoPostDurationSeconds: number | null;
};
type PublishStatus = "waiting" | "scheduled" | "uploading" | "processing" | "published" | "published_privately" | "failed";
type PlatformResult = {
  status: PublishStatus;
  scheduledAt?: string | null;
  targetId?: string;
  message?: string;
  error?: string;
  reconnectUrl?: string | null;
  externalUrl?: string | null;
};

const initialForm: CreateForm = {
  common: { title: "", description: "", tags: [], notes: "", pendingTag: "" },
  overrides: {},
  schedule: { youtube: "", facebook: "", instagram: "", tiktok: "" },
  youtube: { category: "22", visibility: "private", madeForKids: null, playlist: "" },
  facebook: { pageId: "" },
  instagram: { coverFrame: "", altText: "" },
  tiktok: {
    privacy: "SELF_ONLY",
    allowComments: true,
    allowDuet: true,
    allowStitch: true,
    brandContent: false,
    ownBrandContent: false,
    consent: false,
  },
};

const minimumScheduleLeadMs = 5 * 60 * 1000;
const facebookScheduleLeadMs = 10 * 60 * 1000;
const maximumScheduleLeadMs = 30 * 24 * 60 * 60 * 1000;
const activeJobStorageKey = "social-inbox-active-publish-job";
const officialExtraSettings: Record<CreatePlatform, { label: string; href: string; description: string }> = {
  youtube: {
    label: "YouTube Studio",
    href: "https://studio.youtube.com/",
    description: "Add end screens, cards, captions, and other Studio-only options there.",
  },
  facebook: {
    label: "Facebook",
    href: "https://www.facebook.com/",
    description: "Set audience targeting, location, and other Page-only options there.",
  },
  instagram: {
    label: "Instagram",
    href: "https://www.instagram.com/",
    description: "Add location, product tags, collaborators, and music in Instagram.",
  },
  tiktok: {
    label: "TikTok Creator Center",
    href: "https://www.tiktok.com/creator-center",
    description: "Add sounds, location, stickers, and other in-app effects there.",
  },
};

function toLocalDateTimeInput(date: Date) {
  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return localDate.toISOString().slice(0, 16);
}

function scheduleLimits(platform: CreatePlatform) {
  const now = Date.now();
  return {
    min: toLocalDateTimeInput(new Date(
      now + (platform === "facebook" ? facebookScheduleLeadMs : minimumScheduleLeadMs),
    )),
    max: toLocalDateTimeInput(new Date(now + maximumScheduleLeadMs)),
  };
}

function formatScheduledTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function tikTokPrivacyLabel(value: TikTokPrivacy) {
  switch (value) {
    case "PUBLIC_TO_EVERYONE": return "Everyone";
    case "MUTUAL_FOLLOW_FRIENDS": return "Friends";
    case "FOLLOWER_OF_CREATOR": return "Followers";
    case "SELF_ONLY": return "Only me";
  }
}

const textFieldClass =
  "min-w-0 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--foreground)] placeholder:text-[var(--muted)] focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20";
const iconButtonClass =
  "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-emerald-700 hover:bg-emerald-600/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-emerald-500 dark:text-emerald-300 disabled:cursor-not-allowed disabled:opacity-40";

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function readFormDraft(): CreateForm {
  if (typeof window === "undefined") return initialForm;
  try {
    const saved = window.localStorage.getItem("social-inbox-create-post-draft");
    if (!saved) return initialForm;
    const parsed: unknown = JSON.parse(saved);
    if (!isRecord(parsed)) {
      console.error("Could not read the Create post draft: the saved value is not an object.");
      return initialForm;
    }
    const common = isRecord(parsed.common) ? parsed.common : {};
    const overrides = isRecord(parsed.overrides) ? parsed.overrides as PlatformOverrides : {};
    const youtube = isRecord(parsed.youtube) ? parsed.youtube : {};
    const facebook = isRecord(parsed.facebook) ? parsed.facebook : {};
    const instagram = isRecord(parsed.instagram) ? parsed.instagram : {};
    const tiktok = isRecord(parsed.tiktok) ? parsed.tiktok : {};
    const savedSchedule = isRecord(parsed.schedule) ? parsed.schedule : {};
    return {
      common: {
        title: typeof common.title === "string" ? common.title : "",
        description: typeof common.description === "string" ? common.description : "",
        tags: Array.isArray(common.tags) ? common.tags.filter((tag): tag is string => typeof tag === "string") : [],
        notes: typeof common.notes === "string" ? common.notes.slice(0, 300) : "",
        pendingTag: typeof common.pendingTag === "string" ? common.pendingTag.slice(0, 200) : "",
      },
      overrides,
      schedule: {
        youtube: typeof savedSchedule.youtube === "string" ? savedSchedule.youtube : "",
        facebook: typeof savedSchedule.facebook === "string" ? savedSchedule.facebook : "",
        instagram: typeof savedSchedule.instagram === "string" ? savedSchedule.instagram : "",
        tiktok: typeof savedSchedule.tiktok === "string" ? savedSchedule.tiktok : "",
      },
      youtube: {
        category: typeof youtube.category === "string" ? youtube.category : initialForm.youtube.category,
        visibility: youtube.visibility === "public" || youtube.visibility === "unlisted" ? youtube.visibility : "private",
        madeForKids: typeof youtube.madeForKids === "boolean" ? youtube.madeForKids : null,
        playlist: typeof youtube.playlist === "string" ? youtube.playlist : "",
      },
      facebook: { pageId: typeof facebook.pageId === "string" ? facebook.pageId : "" },
      instagram: {
        coverFrame: typeof instagram.coverFrame === "string" ? instagram.coverFrame : "",
        altText: typeof instagram.altText === "string" ? instagram.altText : "",
      },
      tiktok: {
        privacy: tiktok.privacy === "PUBLIC_TO_EVERYONE" ||
          tiktok.privacy === "MUTUAL_FOLLOW_FRIENDS" ||
          tiktok.privacy === "FOLLOWER_OF_CREATOR"
          ? tiktok.privacy
          : "SELF_ONLY",
        allowComments: typeof tiktok.allowComments === "boolean" ? tiktok.allowComments : true,
        allowDuet: typeof tiktok.allowDuet === "boolean" ? tiktok.allowDuet : true,
        allowStitch: typeof tiktok.allowStitch === "boolean" ? tiktok.allowStitch : true,
        brandContent: tiktok.brandContent === true,
        ownBrandContent: tiktok.ownBrandContent === true,
        consent: false,
      },
    };
  } catch (error) {
    console.error("Could not read the Create post draft:", error);
    return initialForm;
  }
}

function mediaTypeFor(media: MediaItem[]): CreateMediaType {
  if (media.some((item) => item.type === "video")) return "video";
  return media.length > 0 ? "images" : "text";
}

function imageMimeFor(file: File) {
  if (file.type === "image/jpeg" || file.type === "image/jpg") return "image/jpeg";
  if (file.type === "image/png" || file.type === "image/webp") return file.type;
  const extension = file.name.split(".").pop()?.toLowerCase();
  if (extension === "jpg" || extension === "jpeg") return "image/jpeg";
  if (extension === "png") return "image/png";
  if (extension === "webp") return "image/webp";
  return "";
}

function videoMimeFor(file: File) {
  if (file.type === "video/mp4" || file.type === "video/quicktime") return file.type;
  const extension = file.name.split(".").pop()?.toLowerCase();
  return extension === "mov" ? "video/quicktime" : extension === "mp4" ? "video/mp4" : "";
}

function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDuration(seconds: number | null) {
  if (seconds === null || !Number.isFinite(seconds)) return "Reading duration...";
  const minutes = Math.floor(seconds / 60);
  const remaining = Math.floor(seconds % 60);
  return `${minutes}:${String(remaining).padStart(2, "0")}`;
}

function taggedCaption(description: string, tags: string[]) {
  const hashtags = tags
    .map((tag) => tag.trim().replace(/^#+/, ""))
    .filter(Boolean)
    .map((tag) => `#${tag}`)
    .join(" ");
  return [description.trim(), hashtags].filter(Boolean).join(" ");
}

function mediaUnavailableReason(platform: CreatePlatform, media: MediaItem[]) {
  const type = mediaTypeFor(media);
  if (!supportsCreateMedia(platform, type)) {
    if (type === "images" && platform === "youtube") return "images are not supported";
    if (type === "text") return "text-only posts are not supported";
    return `${type} posts are not supported`;
  }
  if (type === "images" && media.some((item) => !supportsImageMimeType(platform, imageMimeFor(item.file)))) {
    return platform === "instagram"
      ? "only JPEG images are supported"
      : "this image format is not supported";
  }
  return "";
}

async function uploadToSignedUrl(
  file: File,
  contentType: string,
  role: "media" | "thumbnail",
  onProgress: (progress: number) => void,
) {
  const signedResponse = await fetch("/api/upload/sign", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      fileName: file.name,
      contentType,
      size: file.size,
      role,
    }),
  });
  const signed = await signedResponse.json() as { uploadUrl?: string; path?: string; error?: string };
  if (!signedResponse.ok || !signed.uploadUrl || !signed.path) {
    throw new Error(signed.error || "Could not prepare a direct media upload.");
  }

  await new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("PUT", signed.uploadUrl as string);
    request.setRequestHeader("Content-Type", contentType);
    request.setRequestHeader("x-upsert", "false");
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    };
    request.onerror = () => reject(new Error("The direct upload to private storage failed."));
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) {
        onProgress(100);
        resolve();
      } else {
        let detail = "";
        try {
          const response = JSON.parse(request.responseText) as { message?: unknown; error?: unknown };
          if (typeof response.message === "string") detail = response.message;
          else if (typeof response.error === "string") detail = response.error;
        } catch {
          detail = request.responseText.trim().slice(0, 300);
        }
        reject(new Error(
          `Private storage rejected the media upload (HTTP ${request.status})${detail ? `: ${detail}` : "."}`,
        ));
      }
    };
    request.send(file);
  });
  return signed.path;
}

function InfoLabel({
  children,
  counter,
}: {
  children: React.ReactNode;
  counter?: string;
}) {
  return (
    <div className="mb-1.5 flex items-center justify-between gap-2">
      <span className="text-sm font-semibold text-[var(--foreground)]">{children}</span>
      {counter && <span className="text-xs tabular-nums text-[var(--muted)]">{counter}</span>}
    </div>
  );
}

function SparkleButton({
  label = "Suggest with AI",
  onClick,
  busy = false,
}: {
  label?: string;
  onClick: () => void;
  busy?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      aria-label={label}
      title={label}
      className={iconButtonClass}
    >
      {busy
        ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
        : <Sparkles className="h-4 w-4" aria-hidden="true" />}
    </button>
  );
}

function Toggle({
  label,
  checked,
  onChange,
  disabled = false,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="flex items-center justify-between gap-3 py-1.5 text-sm">
      <span>{label}</span>
      <button
        type="button"
        role="switch"
        aria-label={label}
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        disabled={disabled}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:cursor-not-allowed disabled:opacity-50 ${checked ? "bg-emerald-700" : "bg-[var(--border)]"}`}
      >
        <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${checked ? "translate-x-6" : "translate-x-1"}`} />
      </button>
    </label>
  );
}

function FieldOverrideNote({
  overridden,
  onReset,
}: {
  overridden: boolean;
  onReset: () => void;
}) {
  return (
    <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-[var(--muted)]">
      <span>{overridden ? "Overridden" : "Using common info"}</span>
      {overridden && (
        <button type="button" onClick={onReset} className="font-semibold underline underline-offset-2">
          Reset to common
        </button>
      )}
    </div>
  );
}

export default function CreatePostPage() {
  const [form, setForm] = useState<CreateForm>(initialForm);
  const [draftLoaded, setDraftLoaded] = useState(false);
  const [media, setMedia] = useState<MediaItem[]>([]);
  const mediaUrls = useRef<string[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const thumbnailInput = useRef<HTMLInputElement>(null);
  const thumbnailRef = useRef<File | null>(null);
  const [thumbnail, setThumbnail] = useState<File | null>(null);
  const [thumbnailUpload, setThumbnailUpload] = useState<UploadState>({ status: "idle", progress: 0 });
  const [dragging, setDragging] = useState(false);
  const [mediaError, setMediaError] = useState("");
  const [connections, setConnections] = useState<Connection[]>([]);
  const [connectionsLoaded, setConnectionsLoaded] = useState(false);
  const [connectionsError, setConnectionsError] = useState("");
  const [facebookPages, setFacebookPages] = useState<FacebookPage[]>([]);
  const [pagesError, setPagesError] = useState("");
  const [tiktokCreatorInfo, setTikTokCreatorInfo] = useState<TikTokCreatorInfo | null>(null);
  const [tiktokInfoError, setTikTokInfoError] = useState("");
  const [tiktokReconnectUrl, setTikTokReconnectUrl] = useState("");
  const [selected, setSelected] = useState<Record<CreatePlatform, boolean>>({
    youtube: false,
    facebook: false,
    instagram: false,
    tiktok: false,
  });
  const [previewPlatform, setPreviewPlatform] = useState<CreatePlatform | null>(null);
  const [aiTarget, setAiTarget] = useState<CreatePlatform>("youtube");
  const [aiBusy, setAiBusy] = useState("");
  const [aiError, setAiError] = useState("");
  const [aiErrorDetails, setAiErrorDetails] = useState("");
  const [aiErrorDetailsOpen, setAiErrorDetailsOpen] = useState(false);
  const [undoForm, setUndoForm] = useState<CreateForm | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [settingsPlatform, setSettingsPlatform] = useState<CreatePlatform | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [results, setResults] = useState<Partial<Record<CreatePlatform, PlatformResult>>>({});
  const [detailsOpen, setDetailsOpen] = useState<Partial<Record<CreatePlatform, boolean>>>({});
  const [dryRun, setDryRun] = useState(false);
  const [publishSettingsError, setPublishSettingsError] = useState("");
  const [jobId, setJobId] = useState<string | null>(null);
  const [jobDryRun, setJobDryRun] = useState<boolean | null>(null);
  const [jobError, setJobError] = useState("");
  const [jobReconnectUrl, setJobReconnectUrl] = useState("");
  const [pollAgain, setPollAgain] = useState(0);
  const mediaType = mediaTypeFor(media);
  const mediaCandidates = useMemo(
    () => createPlatformNames.filter((platform) => !mediaUnavailableReason(platform, media)),
    [media],
  );
  const selectedPlatforms = useMemo(
    () => createPlatformNames.filter((platform) => {
      const connection = connections.find((item) => item.platform === platform);
      const connected = connection?.connected === true && connection.status === "connected";
      const readyForLive = connection?.publishingReady === true &&
        (platform !== "tiktok" || tiktokCreatorInfo !== null);
      return selected[platform] &&
        mediaCandidates.includes(platform) &&
        connected &&
        (dryRun || readyForLive);
    }),
    [connections, dryRun, mediaCandidates, selected, tiktokCreatorInfo],
  );
  const facebookConnection = connections.find((item) => item.platform === "facebook");
  const tiktokConnection = connections.find((item) => item.platform === "tiktok");
  const connected = (platform: CreatePlatform) => {
    const connection = connections.find((item) => item.platform === platform);
    return connection?.connected === true && (connection.status === undefined || connection.status === "connected");
  };
  const canSelectPlatform = (platform: CreatePlatform) => {
    if (!connected(platform)) return false;
    if (dryRun) return true;
    const connection = connections.find((item) => item.platform === platform);
    return connection?.publishingReady === true &&
      (platform !== "tiktok" || tiktokCreatorInfo !== null);
  };
  const selectedPage = facebookPages.find((page) => page.id === form.facebook.pageId);

  useEffect(() => {
    setForm(readFormDraft());
    setDraftLoaded(true);
    return () => mediaUrls.current.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  useEffect(() => {
    if (!draftLoaded) return;
    try {
      const savedJobId = window.localStorage.getItem(activeJobStorageKey);
      if (savedJobId) setJobId(savedJobId);
    } catch (error) {
      console.error("Could not restore the active publishing job:", error);
    }
  }, [draftLoaded]);

  useEffect(() => {
    if (!draftLoaded) return;
    const timer = window.setTimeout(() => {
      const { common, overrides, schedule, youtube, facebook, instagram, tiktok } = form;
      try {
        window.localStorage.setItem("social-inbox-create-post-draft", JSON.stringify({
          common,
          overrides,
          schedule,
          youtube,
          facebook,
          instagram,
          tiktok: { ...tiktok, consent: false },
        }));
      } catch (error) {
        console.error("Could not save the Create post draft:", error);
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [draftLoaded, form]);

  useEffect(() => {
    let active = true;
    void fetch("/api/connections", { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json() as { connections?: Connection[]; error?: string };
        if (!response.ok) throw new Error(result.error || "Could not load connections.");
        if (active) setConnections(result.connections ?? []);
      })
      .catch((error: unknown) => {
        if (active) setConnectionsError(error instanceof Error ? error.message : "Could not load connections.");
      })
      .finally(() => {
        if (active) setConnectionsLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    void fetch("/api/settings", { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json() as {
          settings?: { publishDryRun?: boolean };
          error?: string;
          warning?: string;
        };
        if (!response.ok) throw new Error(result.error || "Could not load publishing settings.");
        if (!active) return;
        setDryRun(result.settings?.publishDryRun === true);
        setPublishSettingsError(result.warning || "");
      })
      .catch((error: unknown) => {
        if (active) {
          setDryRun(false);
          setPublishSettingsError(error instanceof Error ? error.message : "Could not load publishing settings.");
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!facebookConnection?.connected || facebookConnection.status !== "connected") {
      setFacebookPages([]);
      return;
    }
    let active = true;
    void fetch("/api/create/options", { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json() as { pages?: FacebookPage[]; error?: string };
        if (!response.ok) throw new Error(result.error || "Could not load Facebook Pages.");
        if (active) {
          setFacebookPages(result.pages ?? []);
          setPagesError("");
        }
      })
      .catch((error: unknown) => {
        if (active) setPagesError(error instanceof Error ? error.message : "Could not load Facebook Pages.");
      });
    return () => {
      active = false;
    };
  }, [facebookConnection?.connected, facebookConnection?.status]);

  useEffect(() => {
    if (
      !tiktokConnection?.connected ||
      tiktokConnection.status !== "connected" ||
      tiktokConnection.publishingReady !== true
    ) {
      setTikTokCreatorInfo(null);
      setTikTokInfoError("");
      setTikTokReconnectUrl("");
      return;
    }
    let active = true;
    setTikTokCreatorInfo(null);
    setTikTokInfoError("");
    setTikTokReconnectUrl("");
    void fetch("/api/create/tiktok", { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json() as {
          creator?: TikTokCreatorInfo;
          error?: string;
          reconnectUrl?: string;
        };
        if (!response.ok || !result.creator) {
          if (active) setTikTokReconnectUrl(result.reconnectUrl || "");
          throw new Error(result.error || "Could not load TikTok creator options.");
        }
        if (active) {
          setTikTokCreatorInfo(result.creator);
          setTikTokInfoError("");
          setTikTokReconnectUrl(result.reconnectUrl || "");
          setForm((current) => ({
            ...current,
            tiktok: {
              ...current.tiktok,
              privacy: result.creator!.privacyLevelOptions.includes(current.tiktok.privacy)
                ? current.tiktok.privacy
                : result.creator!.privacyLevelOptions[0] ?? "SELF_ONLY",
              allowComments: result.creator!.commentDisabled ? false : current.tiktok.allowComments,
              allowDuet: result.creator!.duetDisabled ? false : current.tiktok.allowDuet,
              allowStitch: result.creator!.stitchDisabled ? false : current.tiktok.allowStitch,
            },
          }));
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setTikTokCreatorInfo(null);
          setTikTokInfoError(error instanceof Error ? error.message : "Could not load TikTok creator options.");
          setTikTokReconnectUrl("");
        }
      });
    return () => {
      active = false;
    };
  }, [tiktokConnection?.connected, tiktokConnection?.publishingReady, tiktokConnection?.status]);

  useEffect(() => {
    setSelected((current) => {
      const next = { ...current };
      for (const platform of createPlatformNames) {
        const connection = connections.find((item) => item.platform === platform);
        const platformConnected = connection?.connected === true &&
          connection.status === "connected" &&
          (dryRun || (
            connection.publishingReady === true &&
            (platform !== "tiktok" || tiktokCreatorInfo !== null)
          ));
        if (!mediaCandidates.includes(platform) || !platformConnected) next[platform] = false;
      }
      return next;
    });
  }, [dryRun, mediaCandidates, connections, tiktokCreatorInfo]);

  useEffect(() => {
    if (selectedPlatforms.length === 0) {
      setPreviewPlatform(null);
    } else if (!previewPlatform || !selectedPlatforms.includes(previewPlatform)) {
      setPreviewPlatform(selectedPlatforms[0]);
    }
  }, [previewPlatform, selectedPlatforms]);

  useEffect(() => {
    if (!jobId) return;
    let active = true;
    let timer: number | undefined;
    const poll = async () => {
      try {
        const response = await fetch(`/api/publish/${encodeURIComponent(jobId)}`, {
          cache: "no-store",
        });
        const result = await response.json() as {
          dryRun?: boolean;
          targets?: Array<{
            id: string;
            platform: CreatePlatform;
            status: PublishStatus;
            scheduledAt?: string | null;
            externalUrl?: string | null;
            error?: { message: string; details: string; reconnect: boolean } | null;
            reconnectUrl?: string | null;
          }>;
          error?: string;
        };
        if (!response.ok) throw new Error(result.error || "Could not refresh publish status.");
        if (!active) return;
        if (typeof result.dryRun === "boolean") setJobDryRun(result.dryRun);
        const targets = result.targets ?? [];
        const nextResults: Partial<Record<CreatePlatform, PlatformResult>> = {};
        for (const target of targets) {
          nextResults[target.platform] = {
            targetId: target.id,
            status: target.status,
            scheduledAt: target.scheduledAt,
            message: target.error?.message,
            error: target.error?.details,
            reconnectUrl: target.reconnectUrl,
            externalUrl: target.externalUrl,
          };
        }
        setResults(nextResults);
        const complete = targets.length > 0 &&
          targets.every((target) =>
            target.status === "published" ||
            target.status === "published_privately" ||
            target.status === "failed" ||
            (target.status === "scheduled" &&
              (target.platform === "youtube" || target.platform === "facebook")),
          );
        if (complete) {
          setPublishing(false);
          try {
            if (window.localStorage.getItem(activeJobStorageKey) === jobId) {
              window.localStorage.removeItem(activeJobStorageKey);
            }
          } catch (error) {
            console.error("Could not clear the completed publishing job:", error);
          }
        } else {
          const hasActiveTarget = targets.some((target) =>
            target.status === "waiting" ||
            target.status === "uploading" ||
            target.status === "processing",
          );
          const nextScheduledAt = targets
            .filter((target) =>
              target.status === "scheduled" &&
              target.scheduledAt &&
              (target.platform === "instagram" || target.platform === "tiktok"),
            )
            .map((target) => Date.parse(target.scheduledAt!))
            .filter(Number.isFinite)
            .sort((left, right) => left - right)[0];
          const delay = hasActiveTarget
            ? 3000
            : nextScheduledAt
              ? nextScheduledAt > Date.now()
                ? Math.max(1000, Math.min(60_000, nextScheduledAt - Date.now() + 5000))
                : 30_000
              : 30_000;
          timer = window.setTimeout(() => void poll(), delay);
        }
      } catch (error) {
        if (active) {
          setJobError(error instanceof Error ? error.message : "Could not refresh publish status.");
          timer = window.setTimeout(() => void poll(), 5000);
        }
      }
    };
    void poll();
    return () => {
      active = false;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [jobId, pollAgain]);

  function clearPublishStateForDraft() {
    const hasUnfinishedJob = jobId && (
      Object.keys(results).length === 0 ||
      Object.values(results).some((result) =>
        result?.status === "scheduled" ||
        result?.status === "waiting" ||
        result?.status === "uploading" ||
        result?.status === "processing",
      )
    );
    if (hasUnfinishedJob) return;
    setJobId(null);
    setJobDryRun(null);
    setResults({});
    try {
      window.localStorage.removeItem(activeJobStorageKey);
    } catch (error) {
      console.error("Could not clear the active publishing job:", error);
    }
  }

  const patchForm = (update: (current: CreateForm) => CreateForm) => {
    clearPublishStateForDraft();
    setForm((current) => update(current));
  };

  function setCommon(field: InfoField, value: string | string[]) {
    patchForm((current) => ({
      ...current,
      common: { ...current.common, [field]: value },
    }));
  }

  function updateOverride(platform: CreatePlatform, field: InfoField, value: string | string[]) {
    patchForm((current) => ({
      ...current,
      overrides: {
        ...current.overrides,
        [platform]: { ...current.overrides[platform], [field]: value },
      },
    }));
  }

  function resetOverride(platform: CreatePlatform, ...fields: InfoField[]) {
    patchForm((current) => {
      const overrides = { ...current.overrides };
      const platformOverrides = { ...overrides[platform] };
      for (const field of fields) delete platformOverrides[field];
      if (Object.keys(platformOverrides).length === 0) delete overrides[platform];
      else overrides[platform] = platformOverrides;
      return { ...current, overrides };
    });
  }

  function createMediaItem(file: File, type: MediaItem["type"]): MediaItem {
    const url = URL.createObjectURL(file);
    return {
      id: crypto.randomUUID(),
      file,
      url,
      type,
      width: null,
      height: null,
      duration: null,
      metadataReady: false,
      upload: { status: "pending", progress: 0 },
    };
  }

  function inspectFile(item: MediaItem) {
    const updateMetadata = (metadata: Pick<MediaItem, "width" | "height" | "duration">) => {
      setMedia((current) => current.map((mediaItem) =>
        mediaItem.id === item.id
          ? { ...mediaItem, ...metadata, metadataReady: true }
          : mediaItem,
      ));
    };
    if (item.type === "image") {
      const image = new window.Image();
      image.onload = () => updateMetadata({
        width: image.naturalWidth,
        height: image.naturalHeight,
        duration: null,
      });
      image.onerror = () => updateMetadata({ width: null, height: null, duration: null });
      image.src = item.url;
    } else {
      const video = document.createElement("video");
      video.preload = "metadata";
      video.onloadedmetadata = () => updateMetadata({
        width: video.videoWidth,
        height: video.videoHeight,
        duration: Number.isFinite(video.duration) ? video.duration : null,
      });
      video.onerror = () => updateMetadata({ width: null, height: null, duration: null });
      video.src = item.url;
    }
  }

  async function uploadMediaItem(item: MediaItem) {
    setMedia((current) => current.map((mediaItem) =>
      mediaItem.id === item.id
        ? { ...mediaItem, upload: { status: "uploading", progress: 0 } }
        : mediaItem,
    ));
    try {
      const contentType = item.type === "video" ? videoMimeFor(item.file) : imageMimeFor(item.file);
      const path = await uploadToSignedUrl(item.file, contentType, "media", (progress) => {
        setMedia((current) => current.map((mediaItem) =>
          mediaItem.id === item.id
            ? { ...mediaItem, upload: { ...mediaItem.upload, status: "uploading", progress } }
            : mediaItem,
        ));
      });
      setMedia((current) => current.map((mediaItem) =>
        mediaItem.id === item.id
          ? { ...mediaItem, upload: { status: "uploaded", progress: 100, path } }
          : mediaItem,
      ));
    } catch (error) {
      setMedia((current) => current.map((mediaItem) =>
        mediaItem.id === item.id
          ? {
              ...mediaItem,
              upload: {
                status: "failed",
                progress: mediaItem.upload.progress,
                error: error instanceof Error ? error.message : "The private media upload failed.",
              },
            }
          : mediaItem,
      ));
    }
  }

  async function uploadThumbnail(file: File) {
    setThumbnailUpload({ status: "uploading", progress: 0 });
    try {
      const path = await uploadToSignedUrl(file, imageMimeFor(file), "thumbnail", (progress) => {
        if (thumbnailRef.current === file) {
          setThumbnailUpload({ status: "uploading", progress });
        }
      });
      if (thumbnailRef.current === file) {
        setThumbnailUpload({ status: "uploaded", progress: 100, path });
      }
    } catch (error) {
      if (thumbnailRef.current === file) {
        setThumbnailUpload({
          status: "failed",
          progress: 0,
          error: error instanceof Error ? error.message : "The thumbnail upload failed.",
        });
      }
    }
  }

  function handleFiles(fileList: FileList | File[]) {
    const files = Array.from(fileList);
    setMediaError("");
    if (files.length === 0) return;
    const videos = files.filter((file) =>
      /\.(mp4|mov)$/i.test(file.name) || file.type === "video/mp4" || file.type === "video/quicktime",
    );
    const images = files.filter((file) =>
      /\.(jpe?g|png|webp)$/i.test(file.name) ||
      ["image/jpeg", "image/jpg", "image/png", "image/webp"].includes(file.type),
    );
    if (videos.length + images.length !== files.length || (videos.length > 0 && images.length > 0)) {
      setMediaError("Choose one MP4/MOV video, one or more JPG/PNG/WEBP images, or no media.");
      return;
    }
    if (videos.length > 1 || (videos.length === 1 && files.length !== 1)) {
      setMediaError("Choose one video at a time.");
      return;
    }
    if (videos[0] && videos[0].size > uploadLimits.videoBytes) {
      setMediaError(`The video must be no larger than ${formatBytes(uploadLimits.videoBytes)}.`);
      return;
    }
    const appendImages = videos.length === 0 && mediaType === "images";
    const imageCount = images.length + (appendImages ? media.length : 0);
    if (imageCount > uploadLimits.images) {
      setMediaError(`Choose no more than ${uploadLimits.images} images.`);
      return;
    }
    if (videos.length === 0 && images.length === 0) {
      setMediaError("Choose an MP4/MOV video or a JPG/PNG/WEBP image.");
      return;
    }

    const prepared = files.map((file) =>
      createMediaItem(file, videos.length ? "video" : "image"),
    );
    const nextMedia = appendImages ? [...media, ...prepared] : prepared;
    const retainedUrls = new Set(nextMedia.map((item) => item.url));
    mediaUrls.current
      .filter((url) => !retainedUrls.has(url))
      .forEach((url) => URL.revokeObjectURL(url));
    mediaUrls.current = nextMedia.map((item) => item.url);
    setMedia(nextMedia);
    prepared.forEach((item) => {
      void uploadMediaItem(item);
      inspectFile(item);
    });
    thumbnailRef.current = null;
    setThumbnail(null);
    setThumbnailUpload({ status: "idle", progress: 0 });
    clearPublishStateForDraft();
    setJobError("");
  }

  function removeMedia(index: number) {
    const removed = media[index];
    if (removed) URL.revokeObjectURL(removed.url);
    mediaUrls.current = mediaUrls.current.filter((url) => url !== removed?.url);
    setMedia((current) => current.filter((_, itemIndex) => itemIndex !== index));
    if (removed?.type === "video") {
      thumbnailRef.current = null;
      setThumbnail(null);
      setThumbnailUpload({ status: "idle", progress: 0 });
    }
    clearPublishStateForDraft();
  }

  function clearPostFields() {
    const notes = form.common.notes;
    mediaUrls.current.forEach((url) => URL.revokeObjectURL(url));
    mediaUrls.current = [];
    thumbnailRef.current = null;
    setMedia([]);
    setThumbnail(null);
    setThumbnailUpload({ status: "idle", progress: 0 });
    setForm({
      ...initialForm,
      common: { ...initialForm.common, notes },
    });
    setSelected({ youtube: false, facebook: false, instagram: false, tiktok: false });
    setPreviewPlatform(null);
    setAiTarget("youtube");
    setAiError("");
    setAiErrorDetails("");
    setAiErrorDetailsOpen(false);
    setUndoForm(null);
    setMediaError("");
    setConfirmOpen(false);
    setSettingsPlatform(null);
    if (fileInput.current) fileInput.current.value = "";
    if (thumbnailInput.current) thumbnailInput.current.value = "";
    clearPublishStateForDraft();
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    void handleFiles(event.dataTransfer.files);
  }

  function addTag(value: string) {
    const tag = value.trim().replace(/^#+/, "");
    if (!tag || form.common.tags.includes(tag)) {
      patchForm((current) => ({ ...current, common: { ...current.common, pendingTag: "" } }));
      return;
    }
    setCommon("tags", [...form.common.tags, tag]);
    patchForm((current) => ({ ...current, common: { ...current.common, pendingTag: "" } }));
  }

  function tagKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      addTag(form.common.pendingTag);
    } else if (event.key === "Backspace" && !form.common.pendingTag && form.common.tags.length) {
      setCommon("tags", form.common.tags.slice(0, -1));
    }
  }

  async function requestSuggestion(targetPlatform: CreatePlatform, action: string) {
    setAiBusy(action);
    setAiError("");
    setAiErrorDetails("");
    setAiErrorDetailsOpen(false);
    try {
      const response = await fetch("/api/ai/suggest-post-info", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          notes: form.common.notes,
          mediaType,
          current: {
            title: form.common.title,
            description: form.common.description,
            tags: form.common.tags,
          },
          targetPlatform,
        }),
      });
      const result = await response.json() as {
        title?: string;
        description?: string;
        tags?: string[];
        error?: { message?: string; details?: string };
      };
      if (!response.ok) {
        setAiError(result.error?.message || "Could not create an AI draft.");
        setAiErrorDetails(result.error?.details || "");
        return;
      }
      if (typeof result.title !== "string" || typeof result.description !== "string" || !Array.isArray(result.tags)) {
        throw new Error("The AI returned an invalid post draft.");
      }
      setUndoForm(form);
      if (action === "adapt") {
        patchForm((current) => ({
          ...current,
          overrides: {
            ...current.overrides,
            [targetPlatform]: {
              ...current.overrides[targetPlatform],
              ...(targetPlatform === "youtube" ? { title: result.title } : {}),
              description: result.description,
              tags: result.tags,
            },
          },
        }));
      } else {
        const field = action.replace("common-", "") as InfoField;
        if (field === "tags") setCommon("tags", result.tags);
        else if (field === "title") setCommon("title", result.title);
        else setCommon("description", result.description);
      }
    } catch (error) {
      setAiError(error instanceof Error ? error.message : "Could not create an AI draft.");
      setAiErrorDetails("");
    } finally {
      setAiBusy("");
    }
  }

  function valueFor(platform: CreatePlatform, field: InfoField) {
    const override = form.overrides[platform]?.[field];
    return override === undefined ? form.common[field] : override;
  }

  function platformCaption(platform: "instagram" | "tiktok") {
    return taggedCaption(
      String(valueFor(platform, "description")),
      valueFor(platform, "tags") as string[],
    );
  }

  function platformErrors(platform: CreatePlatform) {
    const errors: string[] = [];
    if (!connected(platform)) errors.push("Connect this account before publishing.");
    const scheduledAt = form.schedule[platform];
    if (scheduledAt) {
      const timestamp = new Date(scheduledAt).getTime();
      const minimumLead = platform === "facebook" ? facebookScheduleLeadMs : minimumScheduleLeadMs;
      if (!Number.isFinite(timestamp) || timestamp <= Date.now() + minimumLead) {
        errors.push(`Schedule posts at least ${platform === "facebook" ? "10" : "5"} minutes in the future.`);
      } else if (timestamp > Date.now() + maximumScheduleLeadMs) {
        errors.push("Posts can only be scheduled up to 30 days ahead.");
      }
    }
    if (platform === "youtube") {
      const title = String(valueFor(platform, "title"));
      const description = String(valueFor(platform, "description"));
      const tags = valueFor(platform, "tags") as string[];
      const totalTags = tags.reduce((total, tag) => total + tag.length + (total ? 1 : 0), 0);
      if (!title.trim()) errors.push("Add a video title.");
      if (title.length > 100) errors.push("YouTube titles must be 100 characters or fewer.");
      if (description.length > 5000) errors.push("YouTube descriptions must be 5,000 characters or fewer.");
      if (title.includes("<") || title.includes(">")) errors.push("YouTube titles cannot contain < or >.");
      if (description.includes("<") || description.includes(">")) errors.push("YouTube descriptions cannot contain < or >.");
      if (totalTags > 500 || tags.some((tag) => tag.length > 100)) errors.push("YouTube tags must total 500 characters or less and each tag must be 100 characters or less.");
      if (form.youtube.madeForKids === null) errors.push("Choose whether this video is made for kids.");
      if (mediaType !== "video") errors.push("YouTube publishing requires a video.");
    }
    if (platform === "facebook") {
      if (!form.facebook.pageId || !selectedPage) errors.push("Choose a Facebook Page.");
      const message = String(valueFor(platform, "description"));
      if (mediaType === "text" && !message.trim()) errors.push("Add text for this post.");
      if (message.length > (createPlatforms.facebook.limits.description ?? 0)) {
        errors.push(`Facebook Page text must be ${createPlatforms.facebook.limits.description} characters or fewer.`);
      }
      if (mediaType === "video" && String(valueFor(platform, "title")).length > (createPlatforms.facebook.limits.videoTitle ?? 0)) {
        errors.push(`Facebook video titles must be ${createPlatforms.facebook.limits.videoTitle} characters or fewer.`);
      }
      const photos = media.filter((item) => item.type === "image");
      if (photos.some((item) =>
        !["image/jpeg", "image/png"].includes(imageMimeFor(item.file)) ||
        item.file.size > (createPlatforms.facebook.limits.photoBytes ?? 0),
      )) errors.push(`Facebook Page photos must be JPEG or PNG and no larger than ${formatBytes(createPlatforms.facebook.limits.photoBytes ?? 0)} each.`);
    }
    if (platform === "instagram") {
      const caption = platformCaption(platform);
      if (caption.length > 2200) errors.push("Instagram captions must be 2,200 characters or fewer.");
      if (form.instagram.altText.length > 1000) errors.push("Instagram alt text must be 1,000 characters or fewer.");
      if (mediaType === "text") errors.push("Instagram posts require media.");
      const photos = media.filter((item) => item.type === "image");
      if (photos.some((item) =>
        !supportsImageMimeType(platform, imageMimeFor(item.file)) ||
        item.file.size > (createPlatforms.instagram.limits.photoBytes ?? 0) ||
        (item.metadataReady && (
          item.width === null ||
          item.height === null ||
          item.width / item.height < 0.8 ||
          item.width / item.height > 1.91
        )),
      ) && mediaType === "images") {
        errors.push("Instagram images must be JPEG, no larger than 8 MB, and have an aspect ratio between 4:5 and 1.91:1.");
      }
      const video = media.find((item) => item.type === "video");
      if (video && (
        video.file.size > (createPlatforms.instagram.limits.videoBytes ?? 0) ||
        (video.metadataReady && video.duration === null) ||
        (video.duration !== null && (video.duration < 3 || video.duration > 900))
      )) {
        errors.push("Instagram Reels must be between 3 seconds and 15 minutes, and no larger than 300 MB.");
      }
      const hashtagCount = (caption.match(/#[\p{L}\p{N}_]+/gu) ?? []).length;
      if (hashtagCount > 30) errors.push("Instagram allows up to 30 hashtags.");
    }
    if (platform === "tiktok") {
      const caption = platformCaption(platform);
      const limit = mediaType === "images" ? 4000 : 2200;
      if (caption.length > limit) errors.push(`TikTok ${mediaType === "images" ? "photo descriptions" : "captions"} must be ${limit} characters or fewer.`);
      if (!form.tiktok.consent) errors.push("Confirm the TikTok posting consent.");
      if (mediaType === "text") errors.push("TikTok posts require media.");
      if (!dryRun && !tiktokCreatorInfo) errors.push(tiktokInfoError || "Load TikTok creator settings before publishing.");
      if (tiktokCreatorInfo && !tiktokCreatorInfo.privacyLevelOptions.includes(form.tiktok.privacy)) {
        errors.push("Choose a privacy option allowed by your TikTok account.");
      }
      if (mediaType === "images" && String(valueFor("tiktok", "title")).length > 90) {
        errors.push("TikTok photo titles must be 90 characters or fewer.");
      }
      const video = media.find((item) => item.type === "video");
      if (video && (
        video.file.size > (createPlatforms.tiktok.limits.videoBytes ?? 0) ||
        (video.metadataReady && video.duration === null) ||
        (video.duration !== null && tiktokCreatorInfo?.maxVideoPostDurationSeconds !== null &&
          tiktokCreatorInfo?.maxVideoPostDurationSeconds !== undefined &&
          video.duration > tiktokCreatorInfo.maxVideoPostDurationSeconds)
      )) {
        errors.push(`TikTok videos must be no larger than 100 MB${tiktokCreatorInfo?.maxVideoPostDurationSeconds ? ` and no longer than ${tiktokCreatorInfo.maxVideoPostDurationSeconds} seconds` : ""}.`);
      }
      const photos = media.filter((item) => item.type === "image");
      if (photos.some((item) =>
        !supportsImageMimeType(platform, imageMimeFor(item.file)) ||
        item.file.size > (createPlatforms.tiktok.limits.photoBytes ?? 0),
      )) {
        errors.push("TikTok photos must be JPEG or WebP and no larger than 20 MB each.");
      }
    }
    return errors;
  }

  const validationByPlatform = Object.fromEntries(
    selectedPlatforms.map((platform) => [platform, platformErrors(platform)]),
  ) as Partial<Record<CreatePlatform, string[]>>;
  const canPublish = selectedPlatforms.length > 0 &&
    !publishing &&
    !jobId &&
    media.every((item) =>
      item.metadataReady && item.upload.status === "uploaded" && Boolean(item.upload.path),
    ) &&
    (!thumbnail || (thumbnailUpload.status === "uploaded" && Boolean(thumbnailUpload.path))) &&
    selectedPlatforms.every((platform) => (validationByPlatform[platform] ?? []).length === 0);
  const reviewPlatforms = createPlatformNames.filter((platform) =>
    selectedPlatforms.includes(platform) || Boolean(results[platform]?.targetId),
  );
  const allSelectedScheduled = selectedPlatforms.length > 0 &&
    selectedPlatforms.every((platform) => Boolean(form.schedule[platform]));
  const someSelectedScheduled = selectedPlatforms.some((platform) => Boolean(form.schedule[platform]));
  const activePublishInProgress = Object.values(results).some((result) =>
    result?.status === "waiting" ||
    result?.status === "uploading" ||
    result?.status === "processing",
  );
  const mediaUploadInProgress = media.some((item) =>
    !item.metadataReady || item.upload.status === "pending" || item.upload.status === "uploading",
  ) || Boolean(thumbnail && (
    thumbnailUpload.status === "pending" || thumbnailUpload.status === "uploading"
  ));

  async function confirmPublish() {
    setConfirmOpen(false);
    setPublishing(true);
    setJobError("");
    setJobReconnectUrl("");
    setResults(Object.fromEntries(
      selectedPlatforms.map((platform) => [platform, { status: "waiting", error: "" }]),
    ) as Partial<Record<CreatePlatform, PlatformResult>>);
    try {
      const uploads: Array<{
        path: string;
        width: number | null;
        height: number | null;
        duration: number | null;
      }> = [];
      for (const item of media) {
        if (item.upload.status !== "uploaded" || !item.upload.path) {
          throw new Error(`Wait for ${item.file.name} to finish uploading before publishing.`);
        }
        uploads.push({
          path: item.upload.path,
          width: item.width,
          height: item.height,
          duration: item.duration,
        });
      }
      if (thumbnail) {
        if (thumbnailUpload.status !== "uploaded" || !thumbnailUpload.path) {
          throw new Error("Wait for the thumbnail to finish uploading before publishing.");
        }
        uploads.push({ path: thumbnailUpload.path, width: null, height: null, duration: null });
      }

      const targets = selectedPlatforms.map((platform) => {
        const platformSettings = platform === "youtube"
          ? {
              title: String(valueFor(platform, "title")),
              description: String(valueFor(platform, "description")),
              tags: valueFor(platform, "tags") as string[],
              category: form.youtube.category,
              visibility: form.youtube.visibility,
              madeForKids: form.youtube.madeForKids,
              playlist: form.youtube.playlist.trim(),
            }
          : platform === "facebook"
            ? {
                pageId: form.facebook.pageId,
                message: String(valueFor(platform, "description")),
                videoTitle: mediaType === "video" ? String(valueFor(platform, "title")) : "",
              }
            : platform === "instagram"
              ? {
                  caption: platformCaption(platform),
                  coverFrame: form.instagram.coverFrame,
                  altText: form.instagram.altText,
                }
              : {
                  caption: platformCaption(platform),
                  photoTitle: mediaType === "images" ? String(valueFor("tiktok", "title")) : "",
                  privacyLevel: form.tiktok.privacy,
                  allowComments: form.tiktok.allowComments,
                  allowDuet: form.tiktok.allowDuet,
                  allowStitch: form.tiktok.allowStitch,
                  brandContent: form.tiktok.brandContent,
                  ownBrandContent: form.tiktok.ownBrandContent,
                  consent: form.tiktok.consent,
                };
        return {
          platform,
          settings: {
            ...platformSettings,
            scheduledAt: form.schedule[platform]
              ? new Date(form.schedule[platform]).toISOString()
              : null,
          },
        };
      });
      const response = await fetch("/api/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          common: {
            title: form.common.title,
            description: form.common.description,
            tags: form.common.tags,
          },
          uploads,
          targets,
        }),
      });
      const created = await response.json() as {
        jobId?: string;
        dryRun?: boolean;
        targets?: Array<{
          id: string;
          platform: CreatePlatform;
          status: PublishStatus;
          scheduled_at?: string | null;
        }>;
        error?: string;
        reconnectUrl?: string;
      };
      if (!response.ok || !created.jobId || !created.targets) {
        setJobError(created.error || "Could not create the publish job.");
        setJobReconnectUrl(created.reconnectUrl || "");
        setResults({});
        return;
      }

      setJobId(created.jobId);
      setJobDryRun(created.dryRun === true);
      try {
        window.localStorage.setItem(activeJobStorageKey, created.jobId);
      } catch (error) {
        console.error("Could not save the active publishing job:", error);
        setJobError("The post was created, but this browser could not save its status for later.");
      }
      setResults(Object.fromEntries(created.targets.map((target) => [
        target.platform,
        {
          targetId: target.id,
          status: target.status,
          scheduledAt: target.scheduled_at,
        },
      ])) as Partial<Record<CreatePlatform, PlatformResult>>);
      await Promise.all(created.targets.filter((target) =>
        target.status !== "scheduled" ||
        target.platform === "youtube" ||
        target.platform === "facebook",
      ).map(async (target) => {
        try {
          const runResponse = await fetch(`/api/publish/${encodeURIComponent(target.id)}/run`, {
            method: "POST",
          });
          const result = await runResponse.json() as { error?: string };
          if (!runResponse.ok) {
            setResults((current) => ({
              ...current,
              [target.platform]: {
                targetId: target.id,
                status: "failed",
                message: result.error || "Could not start this platform.",
                error: result.error || "The target runner could not be started.",
              },
            }));
          }
        } catch {
          setResults((current) => ({
            ...current,
            [target.platform]: {
              targetId: target.id,
              status: "failed",
              message: "Could not start this platform.",
              error: "The request to start this target failed.",
            },
          }));
        }
      }));
      setPollAgain((current) => current + 1);
    } catch (error) {
      setJobError(error instanceof Error ? error.message : "The post could not be prepared.");
    } finally {
      setPublishing(false);
    }
  }

  async function retryPlatform(platform: CreatePlatform) {
    const targetId = results[platform]?.targetId;
    if (!targetId) return;
    setJobError("");
    setResults((current) => ({
      ...current,
      [platform]: { ...current[platform], status: "uploading" },
    }));
    try {
      const response = await fetch(`/api/publish/${encodeURIComponent(targetId)}/run`, {
        method: "POST",
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) {
        setResults((current) => ({
          ...current,
          [platform]: {
            ...current[platform],
            status: "failed",
            message: result.error || "Could not retry this target.",
            error: result.error || "The target runner could not be restarted.",
          },
        }));
        return;
      }
      setPollAgain((current) => current + 1);
    } catch (error) {
      setResults((current) => ({
        ...current,
        [platform]: {
          ...current[platform],
          status: "failed",
          message: "Could not retry this target.",
          error: error instanceof Error ? error.message : "The target runner could not be restarted.",
        },
      }));
    }
  }

  function togglePlatform(platform: CreatePlatform, value: boolean) {
    const hasScheduledTarget = Object.values(results).some((result) => result?.status === "scheduled");
    clearPublishStateForDraft();
    setSelected((current) => ({ ...current, [platform]: value }));
    if (!hasScheduledTarget) {
      setResults((current) => ({ ...current, [platform]: { status: "waiting", error: "" } }));
    }
  }

  function renderCommonField(field: InfoField, title: string) {
    const limit = field === "title"
      ? aiTarget === "youtube"
        ? 100
        : aiTarget === "tiktok"
          ? mediaType === "images" ? 90 : 2200
          : undefined
      : field === "description"
        ? aiTarget === "youtube"
          ? 5000
          : aiTarget === "instagram"
            ? 2200
            : aiTarget === "tiktok"
              ? mediaType === "images" ? 4000 : 2200
              : undefined
        : undefined;
    const fieldValue = field === "tags"
      ? form.common.tags.join(", ")
      : form.common[field];
    const count = field === "tags"
      ? `${form.common.tags.length} tags · ${form.common.tags.reduce((sum, tag) => sum + tag.length, 0)} chars`
      : limit ? `${fieldValue.length}/${limit}` : `${fieldValue.length} characters`;
    return (
      <div key={field}>
        <InfoLabel counter={count}>{title}</InfoLabel>
        <div className="flex items-start gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1.5 focus-within:border-emerald-600">
          {field === "description" ? (
            <textarea
              value={form.common.description}
              onChange={(event) => setCommon("description", event.target.value)}
              rows={4}
              maxLength={limit}
              className="min-h-24 min-w-0 flex-1 resize-y bg-transparent px-2 py-1.5 text-sm text-[var(--foreground)] outline-none placeholder:text-[var(--muted)]"
              placeholder="What should people know?"
              aria-label="Description"
            />
          ) : field === "tags" ? (
            <div className="flex min-h-10 min-w-0 flex-1 flex-wrap items-center gap-1.5 p-1">
              {form.common.tags.map((tag, index) => (
                <span key={`${tag}-${index}`} className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-muted)] px-2 py-1 text-xs text-[var(--foreground)]">
                  #{tag}
                  <button
                    type="button"
                    aria-label={`Remove tag ${tag}`}
                    onClick={() => setCommon("tags", form.common.tags.filter((_, tagIndex) => tagIndex !== index))}
                    className="text-[var(--muted)] hover:text-[var(--foreground)]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
              <input
                value={form.common.pendingTag}
                onChange={(event) => patchForm((current) => ({
                  ...current,
                  common: { ...current.common, pendingTag: event.target.value },
                }))}
                onKeyDown={tagKeyDown}
                onBlur={() => form.common.pendingTag && addTag(form.common.pendingTag)}
                className="min-w-24 flex-1 bg-transparent px-2 py-1 text-sm text-[var(--foreground)] outline-none placeholder:text-[var(--muted)]"
                placeholder="Add a tag, press Enter"
                aria-label="Add tag"
              />
            </div>
          ) : (
            <input
              value={form.common.title}
              onChange={(event) => setCommon("title", event.target.value)}
              maxLength={limit}
              className="min-w-0 flex-1 bg-transparent px-2 py-1.5 text-sm text-[var(--foreground)] outline-none placeholder:text-[var(--muted)]"
              placeholder="Add a clear title"
              aria-label="Title"
            />
          )}
          <SparkleButton
            onClick={() => void requestSuggestion(aiTarget, `common-${field}`)}
            busy={aiBusy === `common-${field}`}
          />
        </div>
      </div>
    );
  }

  function renderOverrideText(
    platform: CreatePlatform,
    field: InfoField,
    label: string,
    value: string,
    limit?: number,
    multiline = false,
    onValueChange?: (value: string) => void,
  ) {
    const override = form.overrides[platform]?.[field] !== undefined;
    return (
      <div>
        <InfoLabel counter={limit ? `${value.length}/${limit}` : `${value.length} characters`}>{label}</InfoLabel>
        {multiline ? (
          <textarea
            value={value}
            onChange={(event) => onValueChange?.(event.target.value)}
            maxLength={limit}
            rows={3}
            className={textFieldClass}
          />
        ) : (
          <input
            value={value}
            onChange={(event) => onValueChange?.(event.target.value)}
            maxLength={limit}
            className={textFieldClass}
          />
        )}
        <FieldOverrideNote
          overridden={override}
          onReset={() => resetOverride(platform, field)}
        />
      </div>
    );
  }

  function renderDeliverySettings(platform: CreatePlatform) {
    const limits = scheduleLimits(platform);
    const scheduledAt = form.schedule[platform];
    const scheduleLocked = Boolean(jobId && results[platform]?.targetId);
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "local time";
    return (
      <section className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] p-3">
        <div>
          <h3 className="text-sm font-semibold">Publishing time</h3>
          <p className="mt-0.5 text-xs text-[var(--muted)]">Choose when this platform should publish automatically.</p>
          {(platform === "instagram" || platform === "tiktok") && (
            <p className="mt-1 text-xs text-[var(--muted)]">
              Scheduled posts for Instagram and TikTok can be a few minutes late.
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label={`${createPlatforms[platform].name} publishing time`}>
          <button
            type="button"
            aria-pressed={!scheduledAt}
            disabled={scheduleLocked}
            onClick={() => patchForm((current) => ({
              ...current,
              schedule: { ...current.schedule, [platform]: "" },
            }))}
            className={`rounded-lg border px-3 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${!scheduledAt ? "border-emerald-600 bg-emerald-600/10 text-[var(--foreground)]" : "border-[var(--border)] hover:bg-[var(--surface)]"}`}
          >
            Publish now
          </button>
          <button
            type="button"
            aria-pressed={Boolean(scheduledAt)}
            disabled={scheduleLocked}
            onClick={() => patchForm((current) => ({
              ...current,
              schedule: {
                ...current.schedule,
                [platform]: current.schedule[platform] || limits.min,
              },
            }))}
            className={`rounded-lg border px-3 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${scheduledAt ? "border-emerald-600 bg-emerald-600/10 text-[var(--foreground)]" : "border-[var(--border)] hover:bg-[var(--surface)]"}`}
          >
            Schedule
          </button>
        </div>
        {scheduledAt && (
          <label className="block">
            <InfoLabel>Publish date and time</InfoLabel>
            <input
              type="datetime-local"
              value={scheduledAt}
              min={limits.min}
              max={limits.max}
              disabled={scheduleLocked}
              onChange={(event) => patchForm((current) => ({
                ...current,
                schedule: { ...current.schedule, [platform]: event.target.value },
              }))}
              className={`${textFieldClass} disabled:cursor-not-allowed disabled:opacity-60`}
            />
            <p className="mt-1 text-[11px] text-[var(--muted)]">
              Uses {timeZone}. Schedule at least {platform === "facebook" ? "10" : "5"} minutes ahead, up to 30 days.
              {scheduleLocked ? " This publish job is already queued." : ""}
            </p>
          </label>
        )}
      </section>
    );
  }

  function renderPlatformSettings(platform: CreatePlatform) {
    const adapt = (
      <button
        type="button"
        onClick={() => void requestSuggestion(platform, "adapt")}
        disabled={aiBusy !== ""}
        aria-label="Adapt for this platform"
        title="Adapt for this platform"
        className={iconButtonClass}
      >
        {aiBusy === "adapt"
          ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
          : <Sparkles className="h-4 w-4" aria-hidden="true" />}
      </button>
    );
    if (platform === "youtube") {
      const title = String(valueFor(platform, "title"));
      const description = String(valueFor(platform, "description"));
      const tags = valueFor(platform, "tags") as string[];
      const tagText = tags.join(", ");
      return (
        <>
          {renderDeliverySettings(platform)}
          <div className="flex items-center justify-between">
            <p className="text-xs text-[var(--muted)]">Adapt the common title, description and tags.</p>{adapt}
          </div>
          {renderOverrideText(platform, "title", "Video title", title, 100, false, (value) => updateOverride(platform, "title", value))}
          {renderOverrideText(platform, "description", "Description", description, 5000, true, (value) => updateOverride(platform, "description", value))}
          {renderOverrideText(platform, "tags", "Tags", tagText, 500, false, (value) => updateOverride(platform, "tags", value.split(",").map((tag) => tag.trim()).filter(Boolean)))}
          <label className="block">
            <InfoLabel>Category</InfoLabel>
            <select value={form.youtube.category} onChange={(event) => patchForm((current) => ({ ...current, youtube: { ...current.youtube, category: event.target.value } }))} className={textFieldClass}>
              <option value="22">People &amp; Blogs</option>
              <option value="24">Entertainment</option>
              <option value="23">Comedy</option>
              <option value="26">Howto &amp; Style</option>
              <option value="28">Science &amp; Technology</option>
              <option value="30">Movies &amp; Animation</option>
              <option value="20">Gaming</option>
              <option value="10">Music</option>
              <option value="17">Sports</option>
            </select>
          </label>
          <label className="block">
            <InfoLabel>Visibility</InfoLabel>
            <select value={form.youtube.visibility} onChange={(event) => patchForm((current) => ({ ...current, youtube: { ...current.youtube, visibility: event.target.value as CreateForm["youtube"]["visibility"] } }))} className={textFieldClass}>
              <option value="public">Public</option>
              <option value="unlisted">Unlisted</option>
              <option value="private">Private</option>
            </select>
          </label>
          <p className="text-xs text-[var(--muted)]">
            YouTube&apos;s upload API can&apos;t set comment availability. Change it in YouTube Studio after publishing.
          </p>
          <fieldset>
            <legend className="mb-1 text-sm font-semibold">Made for kids? <span className="text-rose-600">*</span></legend>
            <div className="flex gap-4 text-sm">
              {[["yes", true], ["no", false]].map(([label, value]) => (
                <label key={String(label)} className="inline-flex items-center gap-2">
                  <input type="radio" name="youtube-made-for-kids" checked={form.youtube.madeForKids === value} onChange={() => patchForm((current) => ({ ...current, youtube: { ...current.youtube, madeForKids: value as boolean } }))} />
                  {label === "yes" ? "Yes" : "No"}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="block">
            <InfoLabel>Playlist ID</InfoLabel>
            <input value={form.youtube.playlist} onChange={(event) => patchForm((current) => ({ ...current, youtube: { ...current.youtube, playlist: event.target.value } }))} className={textFieldClass} placeholder="Optional playlist ID" />
          </label>
          {mediaType === "video" && (
            <div>
              <InfoLabel>Thumbnail</InfoLabel>
              <input
                ref={thumbnailInput}
                type="file"
                accept="image/jpeg,image/png"
                onChange={(event) => {
                  const file = event.target.files?.[0] ?? null;
                  const thumbnailLimit = form.youtube.category === "30"
                    ? createPlatforms.youtube.limits.movieThumbnailBytes ?? 0
                    : createPlatforms.youtube.limits.thumbnailBytes ?? 0;
                  if (file && file.size > thumbnailLimit) {
                    setMediaError(`The YouTube thumbnail must be no larger than ${formatBytes(thumbnailLimit)}.`);
                  } else {
                    setMediaError("");
                    setThumbnail(file);
                    thumbnailRef.current = file;
                    if (file) void uploadThumbnail(file);
                    else setThumbnailUpload({ status: "idle", progress: 0 });
                  }
                  event.target.value = "";
                }}
                className="sr-only"
              />
              <button type="button" onClick={() => thumbnailInput.current?.click()} className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] px-3 py-2 text-xs font-semibold hover:bg-[var(--surface-muted)]">
                <ImagePlus className="h-4 w-4" /> {thumbnail ? thumbnail.name : "Choose JPEG/PNG thumbnail"}
              </button>
              {thumbnail && thumbnailUpload.status === "uploading" && (
                <div className="mt-2" role="status" aria-label="Uploading thumbnail to private storage">
                  <div className="mb-1 flex justify-between text-[11px] text-[var(--muted)]">
                    <span>Uploading thumbnail to private storage</span>
                    <span>{thumbnailUpload.progress}%</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-[var(--surface-muted)]">
                    <div className="h-full bg-emerald-600 transition-[width]" style={{ width: `${thumbnailUpload.progress}%` }} />
                  </div>
                </div>
              )}
              {thumbnail && thumbnailUpload.status === "uploaded" && (
                <p role="status" className="mt-1 text-[11px] text-emerald-700 dark:text-emerald-300">
                  Saved privately. It will not be sent to YouTube until you publish.
                </p>
              )}
              {thumbnail && thumbnailUpload.status === "failed" && (
                <div className="mt-1 text-[11px] text-rose-700 dark:text-rose-300">
                  <p role="alert">{thumbnailUpload.error}</p>
                  <button type="button" onClick={() => void uploadThumbnail(thumbnail)} className="mt-1 font-semibold underline underline-offset-2">
                    Retry thumbnail upload
                  </button>
                </div>
              )}
              <p className="mt-1 text-[11px] text-[var(--muted)]">Up to {formatBytes(form.youtube.category === "30" ? createPlatforms.youtube.limits.movieThumbnailBytes ?? 0 : createPlatforms.youtube.limits.thumbnailBytes ?? 0)}.</p>
            </div>
          )}
        </>
      );
    }
    if (platform === "facebook") {
      const text = String(valueFor(platform, "description"));
      const videoTitle = String(valueFor(platform, "title"));
      return (
        <>
          {renderDeliverySettings(platform)}
          <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-3">
            <InfoLabel>Visibility</InfoLabel>
            <p className="text-sm font-medium">Public</p>
            <p className="mt-1 text-xs text-[var(--muted)]">The Facebook Page publishing API posts publicly; private visibility is not available here.</p>
          </div>
          <div className="flex items-center justify-between">
            <p className="text-xs text-[var(--muted)]">Adapt the common title and description.</p>{adapt}
          </div>
          <label className="block">
            <InfoLabel>Facebook Page</InfoLabel>
            <select value={form.facebook.pageId} onChange={(event) => patchForm((current) => ({ ...current, facebook: { pageId: event.target.value } }))} className={textFieldClass}>
              <option value="">Choose a Page</option>
              {facebookPages.map((page) => <option key={page.id} value={page.id}>{page.name}</option>)}
            </select>
            {pagesError && <p role="alert" className="mt-1 text-xs text-rose-700 dark:text-rose-300">{pagesError}</p>}
          </label>
          {renderOverrideText(platform, "description", "Post text", text, createPlatforms.facebook.limits.description, true, (value) => updateOverride(platform, "description", value))}
          {mediaType === "video" && renderOverrideText(platform, "title", "Video title", videoTitle, createPlatforms.facebook.limits.videoTitle ?? undefined, false, (value) => updateOverride(platform, "title", value))}
        </>
      );
    }
    if (platform === "instagram") {
      const caption = platformCaption(platform);
      return (
        <>
          {renderDeliverySettings(platform)}
          <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-3">
            <InfoLabel>Visibility</InfoLabel>
            <p className="text-sm font-medium">Public</p>
            <p className="mt-1 text-xs text-[var(--muted)]">Instagram publishing uses the professional account&apos;s public visibility; private visibility is not available here.</p>
          </div>
          <div className="flex items-center justify-between">
            <p className="text-xs text-[var(--muted)]">Adapt the common information for Instagram.</p>{adapt}
          </div>
          <label className="block">
            <InfoLabel>Post type</InfoLabel>
            <select disabled value={mediaType === "video" ? "Reel" : media.length > 1 ? "Carousel" : "Photo"} className={textFieldClass}>
              <option>Reel</option>
              <option>Photo</option>
              <option>Carousel</option>
            </select>
          </label>
          <div>
            <InfoLabel counter={`${caption.length}/2200`}>Caption with hashtags</InfoLabel>
            <textarea value={caption} onChange={(event) => {
              updateOverride(platform, "description", event.target.value);
              updateOverride(platform, "tags", []);
            }} rows={4} maxLength={2200} className={textFieldClass} />
            <FieldOverrideNote
              overridden={form.overrides[platform]?.description !== undefined || form.overrides[platform]?.tags !== undefined}
              onReset={() => resetOverride(platform, "description", "tags")}
            />
          </div>
          {mediaType === "video" ? (
            <label className="block">
              <InfoLabel>Reel cover frame</InfoLabel>
              <select value={form.instagram.coverFrame} onChange={(event) => patchForm((current) => ({ ...current, instagram: { ...current.instagram, coverFrame: event.target.value } }))} className={textFieldClass}>
                <option value="">Use the opening frame</option>
                <option value="middle">Middle frame</option>
                <option value="last">Last frame</option>
              </select>
            </label>
          ) : (
            <label className="block">
              <InfoLabel counter={`${form.instagram.altText.length}/1000`}>Alt text</InfoLabel>
              <textarea value={form.instagram.altText} onChange={(event) => patchForm((current) => ({ ...current, instagram: { ...current.instagram, altText: event.target.value } }))} rows={2} maxLength={1000} className={textFieldClass} />
            </label>
          )}
        </>
      );
    }
    const caption = platformCaption(platform);
    const captionLimit = mediaType === "images" ? 4000 : 2200;
    const tiktokPrivacyOptions = tiktokCreatorInfo?.privacyLevelOptions ??
      ["SELF_ONLY", "MUTUAL_FOLLOW_FRIENDS", "PUBLIC_TO_EVERYONE"] as TikTokPrivacy[];
    return (
      <>
        {renderDeliverySettings(platform)}
        <div className="flex items-center justify-between">
          <p className="text-xs text-[var(--muted)]">Adapt the common information for TikTok.</p>{adapt}
        </div>
        {tiktokCreatorInfo && !dryRun && (
          <p className="text-xs text-[var(--muted)]">
            Posting as @{tiktokCreatorInfo.username}
            {mediaType === "video" && tiktokCreatorInfo.maxVideoPostDurationSeconds !== null
              ? ` · Videos up to ${tiktokCreatorInfo.maxVideoPostDurationSeconds} seconds`
              : ""}
          </p>
        )}
        {tiktokInfoError && !dryRun && (
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
            <p>{tiktokInfoError}</p>
            {tiktokReconnectUrl && <Link className="mt-1 inline-block font-semibold underline" href={tiktokReconnectUrl}>Reconnect TikTok</Link>}
          </div>
        )}
        {mediaType === "images" && renderOverrideText(
          "tiktok",
          "title",
          "Photo title",
          String(valueFor("tiktok", "title")),
          90,
          false,
          (value) => updateOverride("tiktok", "title", value),
        )}
        <div>
          <InfoLabel counter={`${caption.length}/${captionLimit}`}>Caption</InfoLabel>
          <textarea value={caption} onChange={(event) => {
            updateOverride(platform, "description", event.target.value);
            updateOverride(platform, "tags", []);
          }} rows={3} maxLength={captionLimit} className={textFieldClass} />
          <FieldOverrideNote
            overridden={form.overrides[platform]?.description !== undefined || form.overrides[platform]?.tags !== undefined}
            onReset={() => resetOverride(platform, "description", "tags")}
          />
        </div>
        <label className="block">
          <InfoLabel>Privacy</InfoLabel>
          <select value={form.tiktok.privacy} onChange={(event) => patchForm((current) => ({ ...current, tiktok: { ...current.tiktok, privacy: event.target.value as CreateForm["tiktok"]["privacy"] } }))} className={textFieldClass}>
            {tiktokPrivacyOptions.map((option) => (
              <option key={option} value={option}>{tikTokPrivacyLabel(option)}</option>
            ))}
          </select>
        </label>
        <div className="space-y-1">
          <Toggle label="Allow comments" checked={form.tiktok.allowComments} disabled={tiktokCreatorInfo?.commentDisabled === true} onChange={(value) => patchForm((current) => ({ ...current, tiktok: { ...current.tiktok, allowComments: value } }))} />
          <Toggle label="Allow duet" checked={form.tiktok.allowDuet} disabled={tiktokCreatorInfo?.duetDisabled === true} onChange={(value) => patchForm((current) => ({ ...current, tiktok: { ...current.tiktok, allowDuet: value } }))} />
          <Toggle label="Allow stitch" checked={form.tiktok.allowStitch} disabled={tiktokCreatorInfo?.stitchDisabled === true} onChange={(value) => patchForm((current) => ({ ...current, tiktok: { ...current.tiktok, allowStitch: value } }))} />
          <Toggle label="Branded content" checked={form.tiktok.brandContent} onChange={(value) => patchForm((current) => ({ ...current, tiktok: { ...current.tiktok, brandContent: value } }))} />
          <Toggle label="Promotional content for my own brand" checked={form.tiktok.ownBrandContent} onChange={(value) => patchForm((current) => ({ ...current, tiktok: { ...current.tiktok, ownBrandContent: value } }))} />
        </div>
        <label className="flex items-start gap-2 text-xs text-[var(--foreground)]">
          <input type="checkbox" checked={form.tiktok.consent} onChange={(event) => patchForm((current) => ({ ...current, tiktok: { ...current.tiktok, consent: event.target.checked } }))} className="mt-0.5 accent-emerald-700" />
          <span>I confirm I have the rights to this content and the information is accurate. <span className="text-rose-600">*</span></span>
        </label>
      </>
    );
  }

  function platformPreviewText(platform: CreatePlatform) {
    if (platform === "youtube") return String(valueFor(platform, "description"));
    if (platform === "facebook") return String(valueFor(platform, "description"));
    return platformCaption(platform);
  }

  return (
    <main className="min-h-[calc(100dvh-52px)] bg-[var(--background)] px-3 pb-[calc(80px+env(safe-area-inset-bottom))] pt-3 text-[var(--foreground)] sm:px-5 sm:pt-5">
      <div className="mx-auto max-w-7xl">
        <header className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h1 className="text-2xl font-bold">Create post</h1>
            <p className="mt-1 text-sm text-[var(--muted)]">Prepare one post for your connected platforms.</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={clearPostFields}
              disabled={publishing || activePublishInProgress}
              title="Clear every post field and media file, but keep Topic or notes for AI"
              className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-semibold hover:bg-[var(--surface-muted)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              Clear all fields (keep AI notes)
            </button>
            <Link href="/profile#profile-connections" className="text-xs font-semibold text-emerald-700 underline underline-offset-2 dark:text-emerald-300">
              Manage connections
            </Link>
          </div>
        </header>

        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.05fr)_minmax(360px,0.95fr)]">
          <section className="space-y-4">
            <section className="app-card p-4 sm:p-5" aria-labelledby="ai-notes-heading">
              <h2 id="ai-notes-heading" className="sr-only">Topic or notes for AI</h2>
              <label className="block">
                <InfoLabel counter={`${form.common.notes.length}/300`}>Topic or notes for AI</InfoLabel>
                <textarea
                  id="ai-notes-input"
                  value={form.common.notes}
                  maxLength={300}
                  onChange={(event) => patchForm((current) => ({ ...current, common: { ...current.common, notes: event.target.value } }))}
                  rows={3}
                  className={textFieldClass}
                  placeholder="Add factual context to guide suggestions."
                />
                <span className="mt-1 block text-[11px] text-[var(--muted)]">AI receives these notes and your common text, never the media file.</span>
              </label>
            </section>

            <section className="app-card p-4 sm:p-5" aria-labelledby="create-media-heading">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div>
                  <h2 id="create-media-heading" className="font-semibold">Media</h2>
                  <p className="mt-0.5 text-xs text-[var(--muted)]">Optional. Files upload immediately to private app storage; nothing goes to social platforms until you publish.</p>
                </div>
                {media.length > 0 && (
                  <button type="button" onClick={() => {
                    mediaUrls.current.forEach((url) => URL.revokeObjectURL(url));
                    mediaUrls.current = [];
                    setMedia([]);
                    thumbnailRef.current = null;
                    setThumbnail(null);
                    setThumbnailUpload({ status: "idle", progress: 0 });
                    clearPublishStateForDraft();
                  }} className="text-xs font-semibold text-[var(--muted)] hover:text-[var(--foreground)]">
                    Remove all
                  </button>
                )}
              </div>
              <input
                ref={fileInput}
                type="file"
                accept="video/mp4,video/quicktime,.mp4,.mov,image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                multiple
                onChange={(event) => {
                  if (event.target.files) void handleFiles(event.target.files);
                  event.target.value = "";
                }}
                className="sr-only"
                aria-label="Choose post media"
              />
              {media.length === 0 ? (
                <div
                  onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={onDrop}
                  className={`grid min-h-36 place-items-center rounded-xl border border-dashed p-5 text-center transition-colors ${dragging ? "border-emerald-600 bg-emerald-500/10" : "border-[var(--border)] bg-[var(--surface-muted)]"}`}
                >
                  <div>
                    <Upload className="mx-auto h-6 w-6 text-[var(--muted)]" />
                    <p className="mt-2 text-sm font-semibold">Drag media here</p>
                    <p className="mt-1 text-xs text-[var(--muted)]">MP4/MOV up to {formatBytes(uploadLimits.videoBytes)} · JPG/PNG/WEBP, up to {uploadLimits.images} images</p>
                    <button type="button" onClick={() => fileInput.current?.click()} className="mt-3 inline-flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs font-semibold hover:bg-[var(--surface-muted)]">
                      <Plus className="h-4 w-4" /> Choose files
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  {media.map((item, index) => (
                    <article key={item.id} className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
                      {item.type === "image" ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={item.url} alt={`Selected image ${index + 1}`} className="h-40 w-full object-contain bg-[var(--surface-muted)]" />
                      ) : (
                        <video src={item.url} controls className="h-40 w-full bg-black object-contain" />
                      )}
                      <div className="flex items-start justify-between gap-2 p-2.5">
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold">{item.file.name}</p>
                          <p className="mt-1 text-[11px] text-[var(--muted)]">
                            {formatBytes(item.file.size)}
                            {item.width && item.height ? ` · ${item.width} × ${item.height}` : ""}
                            {item.type === "video" ? ` · ${formatDuration(item.duration)}` : ""}
                          </p>
                        </div>
                        {item.upload.status === "uploading" && (
                          <div className="px-2.5 pb-2.5" role="status" aria-label={`Uploading ${item.file.name} to private storage`}>
                            <div className="mb-1 flex justify-between text-[11px] text-[var(--muted)]">
                              <span>Uploading to private storage</span>
                              <span>{item.upload.progress}%</span>
                            </div>
                            <div className="h-1.5 overflow-hidden rounded-full bg-[var(--surface-muted)]">
                              <div className="h-full bg-emerald-600 transition-[width]" style={{ width: `${item.upload.progress}%` }} />
                            </div>
                          </div>
                        )}
                        {item.upload.status === "uploaded" && (
                          <p role="status" className="px-2.5 pb-2.5 text-[11px] text-emerald-700 dark:text-emerald-300">
                            Saved privately. It will not be posted until you publish.
                          </p>
                        )}
                        {item.upload.status === "pending" && (
                          <p role="status" className="px-2.5 pb-2.5 text-[11px] text-[var(--muted)]">
                            Preparing private upload...
                          </p>
                        )}
                        {item.upload.status === "failed" && (
                          <div className="px-2.5 pb-2.5 text-[11px] text-rose-700 dark:text-rose-300">
                            <p role="alert">{item.upload.error}</p>
                            <button type="button" onClick={() => void uploadMediaItem(item)} className="mt-1 font-semibold underline underline-offset-2">
                              Retry upload
                            </button>
                          </div>
                        )}
                        <button type="button" aria-label={`Remove ${item.file.name}`} onClick={() => removeMedia(index)} className="rounded-md p-1 text-[var(--muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--foreground)]">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </article>
                  ))}
                  {mediaType === "images" && media.length < uploadLimits.images && (
                    <button type="button" onClick={() => fileInput.current?.click()} className="grid min-h-40 place-items-center rounded-xl border border-dashed border-[var(--border)] text-sm text-[var(--muted)] hover:bg-[var(--surface-muted)]">
                      <span className="text-center"><ImagePlus className="mx-auto mb-2 h-5 w-5" />Add another image</span>
                    </button>
                  )}
                </div>
              )}
              {mediaError && <p role="alert" className="mt-2 text-xs text-rose-700 dark:text-rose-300">{mediaError}</p>}
              <div className="mt-3 flex items-center gap-2 text-xs text-[var(--muted)]">
                {mediaType === "video" ? <FileVideo2 className="h-4 w-4" /> : mediaType === "images" ? <FileImage className="h-4 w-4" /> : <Clock3 className="h-4 w-4" />}
                {mediaType === "text" ? "Text post" : mediaType === "video" ? "Video post" : `${media.length} image${media.length === 1 ? "" : "s"}`}
              </div>
            </section>

            <section className="app-card space-y-4 p-4 sm:p-5" aria-labelledby="common-info-heading">
              <div>
                <h2 id="common-info-heading" className="font-semibold">Common info</h2>
                <p className="mt-0.5 text-xs text-[var(--muted)]">Enter details once; platform settings use these unless overridden.</p>
              </div>
              {renderCommonField("title", "Title")}
              {renderCommonField("description", "Description")}
              {renderCommonField("tags", "Tags")}
              <label className="block max-w-xs">
                <InfoLabel>AI target platform</InfoLabel>
                <select value={aiTarget} onChange={(event) => setAiTarget(event.target.value as CreatePlatform)} className={textFieldClass}>
                  {createPlatformNames.map((platform) => <option key={platform} value={platform}>{createPlatforms[platform].name}</option>)}
                </select>
              </label>
              {undoForm && (
                <p role="status" className="text-xs text-[var(--muted)]">
                  AI draft applied. <button type="button" onClick={() => { setForm(undoForm); setUndoForm(null); }} className="font-semibold underline underline-offset-2">Undo</button>
                </p>
              )}
              {aiError && (
                <div role="alert" className="break-words text-xs text-rose-700 dark:text-rose-300">
                  <p>{aiError}</p>
                  {aiErrorDetails && (
                    <>
                      <button
                        type="button"
                        aria-expanded={aiErrorDetailsOpen}
                        onClick={() => setAiErrorDetailsOpen((current) => !current)}
                        className="mt-1 font-semibold underline underline-offset-2"
                      >
                        Details
                      </button>
                      {aiErrorDetailsOpen && (
                        <p className="mt-1 text-[var(--muted)]">{aiErrorDetails}</p>
                      )}
                    </>
                  )}
                </div>
              )}
            </section>

            <section className="app-card p-4 sm:p-5" aria-labelledby="platforms-heading">
              <div className="mb-3">
                <h2 id="platforms-heading" className="font-semibold">Platforms</h2>
                <p className="mt-0.5 text-xs text-[var(--muted)]">Only media-compatible platforms are listed.</p>
              </div>
              {connectionsError && <p role="alert" className="mb-3 break-words text-xs text-rose-700 dark:text-rose-300">{connectionsError}</p>}
              <p className="mb-2 text-xs text-[var(--muted)]">
                {dryRun
                  ? "Dry run is on: mock publishers will be used."
                    : "Dry run is off: selected platforms publish for real after confirmation."}
              </p>
              {publishSettingsError && (
                <p role="status" className="mb-3 text-xs text-amber-700 dark:text-amber-300">
                  Publishing settings could not be loaded. Dry run is off until the server confirms otherwise.
                </p>
              )}
              <div className="divide-y divide-[var(--border)]">
                {mediaCandidates.map((platform) => (
                  <div key={platform} className="py-3">
                    {(() => {
                      const connection = connections.find((item) => item.platform === platform);
                      const canUse = canSelectPlatform(platform);
                      const needsReconnect = Boolean(connection?.publishingMessage) && !dryRun;
                      const needsTikTokPermission = platform === "tiktok" &&
                        connected(platform) &&
                        connection?.publishingReady === false;
                      const liveNotReady = !dryRun && connected(platform) && (
                        connection?.publishingReady !== true ||
                        (platform === "tiktok" && tiktokCreatorInfo === null)
                      );
                      return (
                    <>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold">{createPlatforms[platform].name}</p>
                        <p className="text-xs text-[var(--muted)]">
                          {connectionsLoaded
                            ? needsTikTokPermission
                              ? "Needs permission"
                              : needsReconnect
                              ? connection?.publishingMessage
                              : connected(platform)
                                ? connection?.accountName || "Connected"
                                : connection?.status === "token_expired"
                                  ? "Connection expired"
                                  : connection?.status === "no_page"
                                    ? "Needs a Facebook Page"
                                    : "Not connected"
                            : "Checking connection..."}
                        </p>
                      </div>
                      {connectionsLoaded && canUse ? (
                        <Toggle
                          label={`Publish to ${createPlatforms[platform].name}`}
                          checked={selected[platform]}
                          onChange={(value) => togglePlatform(platform, value)}
                        />
                      ) : connectionsLoaded && needsTikTokPermission ? (
                        <span className="rounded-full bg-amber-500/10 px-2.5 py-1 text-xs font-semibold text-amber-800 dark:text-amber-200">
                          Needs permission
                        </span>
                      ) : connectionsLoaded && (needsReconnect || connection?.status === "token_expired") ? (
                        <Link href={createPlatforms[platform].connectHref} className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-semibold hover:bg-[var(--surface-muted)]">
                          Reconnect <ChevronDown className="h-3.5 w-3.5 -rotate-90" />
                        </Link>
                      ) : connectionsLoaded && liveNotReady ? (
                        <span className="text-xs text-[var(--muted)]">
                          {platform === "tiktok"
                            ? tiktokInfoError || "Loading creator options..."
                            : connection?.publishingMessage || "Enable Dry run to test"}
                        </span>
                      ) : connectionsLoaded ? (
                        <Link href={createPlatforms[platform].connectHref} className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-semibold hover:bg-[var(--surface-muted)]">
                          Connect <ChevronDown className="h-3.5 w-3.5 -rotate-90" />
                        </Link>
                      ) : (
                        <span className="h-6 w-11 animate-pulse rounded-full bg-[var(--surface-muted)]" />
                      )}
                    </div>
                    {needsTikTokPermission && (
                      <div role="status" className="mt-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
                        <p className="font-semibold">Reconnect TikTok to allow posting</p>
                        <p className="mt-1 text-[var(--muted)]">The TikTok account did not grant the video.publish permission.</p>
                        <Link href={createPlatforms.tiktok.connectHref} className="mt-2 inline-flex font-semibold underline underline-offset-2">
                          Reconnect TikTok
                        </Link>
                      </div>
                    )}
                    {selected[platform] && canUse && (
                      <>
                        <button
                          type="button"
                          aria-haspopup="dialog"
                          onClick={() => setSettingsPlatform(platform)}
                          className="mt-3 inline-flex w-full items-center justify-between rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] px-3 py-2.5 text-left text-sm font-semibold hover:bg-[var(--surface)]"
                        >
                          <span>Platform settings</span>
                          <ChevronDown className="h-4 w-4 -rotate-90" aria-hidden="true" />
                        </button>
                        {(validationByPlatform[platform] ?? platformErrors(platform)).length > 0 && (
                          <ul className="mt-2 space-y-1 text-xs text-amber-700 dark:text-amber-300">
                            {(validationByPlatform[platform] ?? platformErrors(platform)).map((message) => <li key={message}>• {message}</li>)}
                          </ul>
                        )}
                      </>
                    )}
                    </>
                      );
                    })()}
                  </div>
                ))}
              </div>
              <p className="mt-3 text-[11px] text-[var(--muted)]">
                Not available for this media or mode: {createPlatformNames.filter((platform) => !mediaCandidates.includes(platform) || (!dryRun && platform !== "youtube" && platform !== "facebook")).map((platform) => {
                  if (!mediaCandidates.includes(platform)) return `${createPlatforms[platform].name} (${mediaUnavailableReason(platform, media)})`;
                  return `${createPlatforms[platform].name} (real publishing is not available yet)`;
                }).join(", ") || "none"}
              </p>
            </section>
          </section>

          <aside className="space-y-4 lg:sticky lg:top-16" aria-label="Live preview and publish review">
            <section id="create-preview" className="app-card p-4 sm:p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="font-semibold">Live preview</h2>
                  <p className="mt-0.5 text-xs text-[var(--muted)]">Preview only. Posts are not sent to platforms.</p>
                </div>
                {selectedPlatforms.length > 0 && <span className="rounded-full bg-[var(--surface-muted)] px-2 py-1 text-[10px] font-semibold">{selectedPlatforms.length} selected</span>}
              </div>
              {selectedPlatforms.length > 0 ? (
                <>
                  <div role="tablist" aria-label="Preview platforms" className="mt-4 flex flex-wrap gap-1 border-b border-[var(--border)]">
                    {selectedPlatforms.map((platform) => (
                      <button key={platform} type="button" role="tab" aria-selected={previewPlatform === platform} onClick={() => setPreviewPlatform(platform)} className={`rounded-t-lg px-3 py-2 text-xs font-semibold ${previewPlatform === platform ? "border-b-2 border-emerald-600 text-[var(--foreground)]" : "text-[var(--muted)] hover:text-[var(--foreground)]"}`}>
                        {createPlatforms[platform].name}
                      </button>
                    ))}
                  </div>
                  {previewPlatform && (
                    <article className="mt-4 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
                      {media.length > 0 && (
                        <div className="grid max-h-80 grid-cols-2 gap-0.5 overflow-hidden bg-[var(--surface-muted)]">
                          {media.map((item, index) => item.type === "video"
                            ? <video key={item.url} src={item.url} controls className="col-span-2 max-h-80 w-full bg-black object-contain" />
                            : (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img key={item.url} src={item.url} alt={`Preview image ${index + 1}`} className="h-40 w-full object-cover" />
                            ))}
                        </div>
                      )}
                      <div className="space-y-2 p-4">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                          {createPlatforms[previewPlatform].name}
                          {previewPlatform === "instagram" ? ` · ${mediaType === "video" ? "Reel" : media.length > 1 ? "Carousel" : media.length === 1 ? "Photo" : "Text"}` : ""}
                        </p>
                        <h3 className="break-words font-semibold">
                          {previewPlatform === "youtube" || (previewPlatform === "facebook" && mediaType === "video")
                            ? String(valueFor(previewPlatform, "title")) || "Your post title"
                            : selectedPage?.name || "Your post"}
                        </h3>
                        <p className="min-h-12 whitespace-pre-wrap break-words text-sm text-[var(--muted)]">
                          {platformPreviewText(previewPlatform) || "Your post text will appear here."}
                        </p>
                        {mediaType === "text" && previewPlatform === "facebook" && <span className="text-xs text-[var(--muted)]">Text post</span>}
                      </div>
                    </article>
                  )}
                </>
              ) : (
                <div className="mt-4 rounded-xl border border-dashed border-[var(--border)] p-8 text-center text-sm text-[var(--muted)]">
                  Choose a connected platform to see its preview.
                </div>
              )}
            </section>

            <section className="app-card p-4 sm:p-5" aria-labelledby="review-heading">
              <h2 id="review-heading" className="font-semibold">Review and publish</h2>
              <div className="mt-3 rounded-lg bg-[var(--surface-muted)] p-3 text-sm">
                <p className="font-semibold">{form.common.title || "Untitled post"}</p>
                <p className="mt-1 text-xs text-[var(--muted)]">
                  {jobId
                    ? "Saved publishing job"
                    : media.length === 0
                      ? "Text only"
                      : `${media.length} ${mediaType === "video" ? "video" : `image${media.length === 1 ? "" : "s"}`}`}
                  {" · "}
                  {reviewPlatforms.length ? reviewPlatforms.map((platform) => createPlatforms[platform].name).join(", ") : "No platforms selected"}
                </p>
              </div>
              {reviewPlatforms.length > 0 && (
                <div className="mt-3 space-y-2">
                  {reviewPlatforms.map((platform) => {
                    const result = results[platform] ?? { status: "waiting" as const };
                    const plannedAt = result.status === "scheduled" || !result.targetId
                      ? result.scheduledAt || form.schedule[platform]
                      : null;
                    return (
                      <div key={platform} className="rounded-lg border border-[var(--border)] p-3">
                        <div className="flex items-center justify-between gap-2 text-sm">
                          <span className="font-semibold">{createPlatforms[platform].name}</span>
                          <span className={`inline-flex items-center gap-1.5 text-xs ${result.status === "failed" ? "text-rose-700 dark:text-rose-300" : result.status === "published" || result.status === "published_privately" ? "text-emerald-700 dark:text-emerald-300" : result.status === "scheduled" ? "text-amber-700 dark:text-amber-300" : "text-[var(--muted)]"}`}>
                            {result.status === "uploading" || result.status === "processing"
                              ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                              : result.status === "published" || result.status === "published_privately"
                                ? <Check className="h-3.5 w-3.5" />
                                : result.status === "failed"
                                  ? <AlertCircle className="h-3.5 w-3.5" />
                                  : <Clock3 className="h-3.5 w-3.5" />}
                            {result.status === "published_privately"
                              ? "Published privately"
                              : result.status[0].toLocaleUpperCase() + result.status.slice(1)}
                          </span>
                        </div>
                        {plannedAt && (
                          <p className="mt-1 text-xs text-[var(--muted)]">
                            {result.status === "scheduled" ? "Scheduled for " : "Will publish at "}
                            {formatScheduledTime(plannedAt)}
                          </p>
                        )}
                        {result.status === "published" && (
                          result.externalUrl ? (
                            <a href={result.externalUrl} target="_blank" rel="noreferrer" className="mt-1 inline-block text-xs font-semibold text-emerald-700 underline underline-offset-2 dark:text-emerald-300">
                              View post
                            </a>
                          ) : (
                            <p className="mt-1 text-xs text-[var(--muted)]">Mock publish complete.</p>
                          )
                        )}
                        {result.status === "published_privately" && (
                          <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">
                            {result.message || "Published privately. Saved as Only me."}
                          </p>
                        )}
                        {result.status === "published" && result.message && (
                          <div className="mt-2 space-y-1 text-xs text-amber-700 dark:text-amber-300">
                            <p>{result.message}</p>
                            {result.error && (
                              <>
                                <button
                                  type="button"
                                  aria-expanded={detailsOpen[platform] === true}
                                  onClick={() => setDetailsOpen((current) => ({
                                    ...current,
                                    [platform]: !current[platform],
                                  }))}
                                  className="font-semibold underline underline-offset-2"
                                >
                                  Details
                                </button>
                                {detailsOpen[platform] && (
                                  <p className="break-words text-[var(--muted)]">{result.error}</p>
                                )}
                              </>
                            )}
                          </div>
                        )}
                        {jobDryRun === false &&
                          (result.status === "published" || result.status === "published_privately") && (
                            <div className="mt-3 rounded-lg bg-[var(--surface-muted)] p-3">
                              <p className="text-xs text-[var(--muted)]">
                                {officialExtraSettings[platform].description}
                              </p>
                              <a
                                href={officialExtraSettings[platform].href}
                                target="_blank"
                                rel="noreferrer"
                                className="mt-2 inline-flex text-xs font-semibold text-emerald-700 underline underline-offset-2 dark:text-emerald-300"
                              >
                                Open {officialExtraSettings[platform].label} for extra options
                              </a>
                            </div>
                          )}
                        {result.status === "failed" && (
                          <div className="mt-2 space-y-2 text-xs">
                            <p role="alert" className="text-rose-700 dark:text-rose-300">
                              {result.message || "This platform could not publish the post."}
                            </p>
                            <div className="flex flex-wrap items-center gap-3">
                              {result.reconnectUrl && (
                                <Link href={result.reconnectUrl} className="font-semibold text-emerald-700 underline underline-offset-2 dark:text-emerald-300">
                                  Reconnect
                                </Link>
                              )}
                              <button type="button" aria-expanded={detailsOpen[platform] === true} onClick={() => setDetailsOpen((current) => ({ ...current, [platform]: !current[platform] }))} className="font-semibold underline underline-offset-2">Details</button>
                              <button type="button" onClick={() => void retryPlatform(platform)} disabled={publishing || !result.targetId} className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-300 disabled:opacity-50">
                                <RefreshCw className="h-3 w-3" /> Retry
                              </button>
                            </div>
                            {detailsOpen[platform] && (
                              <p className="break-words text-[var(--muted)]">{result.error || "No additional details were returned."}</p>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              {jobError && (
                <div role="alert" className="mt-3 rounded-lg border border-rose-300/60 bg-rose-50/60 p-3 text-xs text-rose-700 dark:bg-rose-950/20 dark:text-rose-300">
                  <p>{jobError}</p>
                  {jobReconnectUrl && <Link href={jobReconnectUrl} className="mt-1 inline-block font-semibold underline underline-offset-2">Reconnect</Link>}
                </div>
              )}
              <button
                type="button"
                onClick={() => setConfirmOpen(true)}
                disabled={!canPublish}
                className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {publishing && <LoaderCircle className="h-4 w-4 animate-spin" />}
                {publishing
                  ? "Preparing..."
                  : dryRun
                    ? "Start dry run"
                    : allSelectedScheduled
                      ? "Schedule posts"
                      : someSelectedScheduled
                        ? "Publish and schedule"
                        : "Publish"}
              </button>
              <p className="mt-2 text-center text-[11px] text-[var(--muted)]">
                {dryRun
                  ? "Mock adapters wait 2 seconds per platform. No post is sent to social platforms."
                  : "Media is uploaded privately as soon as it is selected. Publishing starts only after confirmation."}
              </p>
              {mediaUploadInProgress && (
                <p role="status" className="mt-2 text-center text-xs text-[var(--muted)]">
                  Preparing and uploading media to private app storage. Publish will be available when both finish.
                </p>
              )}
              {!connectionsLoaded && <p role="status" className="mt-2 text-center text-xs text-[var(--muted)]">Checking connected accounts...</p>}
            </section>
          </aside>
        </div>
      </div>

      {settingsPlatform && (
        <div
          className="fixed inset-0 z-[70] grid place-items-center bg-slate-950/60 p-3 sm:p-6"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) setSettingsPlatform(null);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="platform-settings-title"
            className="flex max-h-[90dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] text-[var(--foreground)] shadow-2xl"
          >
            <header className="flex items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-3 sm:px-6">
              <div>
                <h2 id="platform-settings-title" className="text-lg font-bold">
                  {createPlatforms[settingsPlatform].name} settings
                </h2>
                <p className="text-xs text-[var(--muted)]">Set publishing time, visibility, and platform-specific details.</p>
              </div>
              <button
                type="button"
                onClick={() => setSettingsPlatform(null)}
                aria-label="Close platform settings"
                title="Close"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border)] hover:bg-[var(--surface-muted)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </header>
            <div className="space-y-5 overflow-y-auto p-4 sm:p-6">
              {jobId && results[settingsPlatform]?.targetId && (
                <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
                  This publish job is already saved. Changes here will not modify the queued post.
                </p>
              )}
              {renderPlatformSettings(settingsPlatform)}
            </div>
            <footer className="flex justify-end border-t border-[var(--border)] px-4 py-3 sm:px-6">
              <button
                type="button"
                onClick={() => setSettingsPlatform(null)}
                className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
              >
                Done
              </button>
            </footer>
          </section>
        </div>
      )}

      {confirmOpen && (
        <div className="fixed inset-0 z-[80] grid place-items-center bg-slate-950/50 p-4" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) setConfirmOpen(false); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="publish-confirm-title" className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 text-[var(--foreground)] shadow-2xl">
            <h2 id="publish-confirm-title" className="text-lg font-bold">
              {allSelectedScheduled
                ? `Schedule to ${selectedPlatforms.map((platform) => createPlatforms[platform].name).join(", ")}?`
                : someSelectedScheduled
                  ? "Confirm publishing times"
                  : `Publish to ${selectedPlatforms.map((platform) => createPlatforms[platform].name).join(", ")} now?`}
            </h2>
            <p className="mt-2 text-sm text-[var(--muted)]">
              {dryRun
                ? "This dry run uses mock publishers. No media or post data is sent to social platforms."
                : "This uploads the selected media and publishes each post at its chosen time."}
            </p>
            <ul className="mt-3 space-y-1 text-sm">
              {selectedPlatforms.map((platform) => (
                <li key={platform} className="flex justify-between gap-3">
                  <span>{createPlatforms[platform].name}</span>
                  <span className="text-right text-[var(--muted)]">
                    {form.schedule[platform]
                      ? formatScheduledTime(new Date(form.schedule[platform]).toISOString())
                      : "Publish now"}
                  </span>
                </li>
              ))}
            </ul>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setConfirmOpen(false)} className="rounded-lg border border-[var(--border)] px-3 py-2 text-sm font-semibold hover:bg-[var(--surface-muted)]">Cancel</button>
              <button type="button" onClick={() => void confirmPublish()} className="rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-800">
                {dryRun ? "Confirm dry run" : allSelectedScheduled ? "Schedule posts" : "Confirm"}
              </button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
