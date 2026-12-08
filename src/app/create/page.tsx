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
type PlatformOverrides = Partial<Record<
  CreatePlatform,
  Partial<Record<InfoField, string | string[]>>
>>;

type CreateForm = {
  common: { title: string; description: string; tags: string[]; notes: string; pendingTag: string };
  overrides: PlatformOverrides;
  youtube: {
    category: string;
    visibility: "public" | "unlisted" | "private";
    madeForKids: boolean | null;
    playlist: string;
  };
  facebook: { pageId: string };
  instagram: { coverFrame: string; altText: string };
  tiktok: {
    privacy: "Only me" | "Friends" | "Everyone";
    allowComments: boolean;
    allowDuet: boolean;
    allowStitch: boolean;
    commercialContent: boolean;
    consent: boolean;
  };
};

type MediaItem = {
  file: File;
  url: string;
  type: "video" | "image";
  width: number | null;
  height: number | null;
  duration: number | null;
};

type Connection = {
  platform: string;
  connected: boolean;
  status?: string;
  accountName?: string;
};

type FacebookPage = { id: string; name: string };
type PublishStatus = "waiting" | "uploading" | "processing" | "published" | "failed";
type PlatformResult = { status: PublishStatus; error: string };

const initialForm: CreateForm = {
  common: { title: "", description: "", tags: [], notes: "", pendingTag: "" },
  overrides: {},
  youtube: { category: "22", visibility: "public", madeForKids: null, playlist: "" },
  facebook: { pageId: "" },
  instagram: { coverFrame: "", altText: "" },
  tiktok: {
    privacy: "Only me",
    allowComments: true,
    allowDuet: true,
    allowStitch: true,
    commercialContent: false,
    consent: false,
  },
};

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
    return {
      common: {
        title: typeof common.title === "string" ? common.title : "",
        description: typeof common.description === "string" ? common.description : "",
        tags: Array.isArray(common.tags) ? common.tags.filter((tag): tag is string => typeof tag === "string") : [],
        notes: typeof common.notes === "string" ? common.notes.slice(0, 300) : "",
        pendingTag: typeof common.pendingTag === "string" ? common.pendingTag.slice(0, 200) : "",
      },
      overrides,
      youtube: {
        category: typeof youtube.category === "string" ? youtube.category : initialForm.youtube.category,
        visibility: youtube.visibility === "unlisted" || youtube.visibility === "private" ? youtube.visibility : "public",
        madeForKids: typeof youtube.madeForKids === "boolean" ? youtube.madeForKids : null,
        playlist: typeof youtube.playlist === "string" ? youtube.playlist : "",
      },
      facebook: { pageId: typeof facebook.pageId === "string" ? facebook.pageId : "" },
      instagram: {
        coverFrame: typeof instagram.coverFrame === "string" ? instagram.coverFrame : "",
        altText: typeof instagram.altText === "string" ? instagram.altText : "",
      },
      tiktok: {
        privacy: tiktok.privacy === "Friends" || tiktok.privacy === "Everyone" ? tiktok.privacy : "Only me",
        allowComments: typeof tiktok.allowComments === "boolean" ? tiktok.allowComments : true,
        allowDuet: typeof tiktok.allowDuet === "boolean" ? tiktok.allowDuet : true,
        allowStitch: typeof tiktok.allowStitch === "boolean" ? tiktok.allowStitch : true,
        commercialContent: tiktok.commercialContent === true,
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
  if (file.type === "image/jpg") return "image/jpeg";
  if (file.type) return file.type;
  const extension = file.name.split(".").pop()?.toLowerCase();
  if (extension === "jpg" || extension === "jpeg") return "image/jpeg";
  if (extension === "png") return "image/png";
  if (extension === "webp") return "image/webp";
  return "";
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

function delay(milliseconds: number) {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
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
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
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
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 ${checked ? "bg-emerald-700" : "bg-[var(--border)]"}`}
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
  const [thumbnail, setThumbnail] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [mediaError, setMediaError] = useState("");
  const [connections, setConnections] = useState<Connection[]>([]);
  const [connectionsLoaded, setConnectionsLoaded] = useState(false);
  const [connectionsError, setConnectionsError] = useState("");
  const [facebookPages, setFacebookPages] = useState<FacebookPage[]>([]);
  const [pagesError, setPagesError] = useState("");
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
  const [undoForm, setUndoForm] = useState<CreateForm | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [results, setResults] = useState<Partial<Record<CreatePlatform, PlatformResult>>>({});
  const [detailsOpen, setDetailsOpen] = useState<Partial<Record<CreatePlatform, boolean>>>({});
  const mediaType = mediaTypeFor(media);
  const mediaCandidates = useMemo(
    () => createPlatformNames.filter((platform) => !mediaUnavailableReason(platform, media)),
    [media],
  );
  const selectedPlatforms = useMemo(
    () => createPlatformNames.filter((platform) => selected[platform] && mediaCandidates.includes(platform)),
    [mediaCandidates, selected],
  );
  const facebookConnection = connections.find((item) => item.platform === "facebook");
  const connected = (platform: CreatePlatform) => {
    const connection = connections.find((item) => item.platform === platform);
    return connection?.connected === true && (connection.status === undefined || connection.status === "connected");
  };
  const selectedPage = facebookPages.find((page) => page.id === form.facebook.pageId);

  useEffect(() => {
    setForm(readFormDraft());
    setDraftLoaded(true);
    return () => mediaUrls.current.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  useEffect(() => {
    if (!draftLoaded) return;
    const timer = window.setTimeout(() => {
      const { common, overrides, youtube, facebook, instagram, tiktok } = form;
      try {
        window.localStorage.setItem("social-inbox-create-post-draft", JSON.stringify({
          common,
          overrides,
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
    setSelected((current) => {
      const next = { ...current };
      for (const platform of createPlatformNames) {
        const connection = connections.find((item) => item.platform === platform);
        const platformConnected = connection?.connected === true &&
          (connection.status === undefined || connection.status === "connected");
        if (!mediaCandidates.includes(platform) || !platformConnected) next[platform] = false;
      }
      return next;
    });
  }, [mediaCandidates, connections]);

  useEffect(() => {
    if (selectedPlatforms.length === 0) {
      setPreviewPlatform(null);
    } else if (!previewPlatform || !selectedPlatforms.includes(previewPlatform)) {
      setPreviewPlatform(selectedPlatforms[0]);
    }
  }, [previewPlatform, selectedPlatforms]);

  const patchForm = (update: (current: CreateForm) => CreateForm) => {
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

  async function inspectFile(file: File, type: MediaItem["type"]): Promise<MediaItem> {
    const url = URL.createObjectURL(file);
    const item: MediaItem = { file, url, type, width: null, height: null, duration: null };
    if (type === "image") {
      await new Promise<void>((resolve) => {
        const image = new window.Image();
        image.onload = () => {
          item.width = image.naturalWidth;
          item.height = image.naturalHeight;
          resolve();
        };
        image.onerror = () => resolve();
        image.src = url;
      });
    } else {
      await new Promise<void>((resolve) => {
        const video = document.createElement("video");
        video.preload = "metadata";
        video.onloadedmetadata = () => {
          item.width = video.videoWidth;
          item.height = video.videoHeight;
          item.duration = video.duration;
          resolve();
        };
        video.onerror = () => resolve();
        video.src = url;
      });
    }
    return item;
  }

  async function handleFiles(fileList: FileList | File[]) {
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
    if (images.length > uploadLimits.images) {
      setMediaError(`Choose no more than ${uploadLimits.images} images.`);
      return;
    }
    if (videos.length === 0 && images.length === 0) {
      setMediaError("Choose an MP4/MOV video or a JPG/PNG/WEBP image.");
      return;
    }

    const prepared = await Promise.all(files.map((file) =>
      inspectFile(file, videos.length ? "video" : "image"),
    ));
    mediaUrls.current.forEach((url) => URL.revokeObjectURL(url));
    mediaUrls.current = prepared.map((item) => item.url);
    setMedia(prepared);
    setThumbnail(null);
    setResults({});
  }

  function removeMedia(index: number) {
    const removed = media[index];
    if (removed) URL.revokeObjectURL(removed.url);
    mediaUrls.current = mediaUrls.current.filter((url) => url !== removed?.url);
    setMedia((current) => current.filter((_, itemIndex) => itemIndex !== index));
    setResults({});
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
        throw new Error([result.error?.message, result.error?.details].filter(Boolean).join(" "));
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
      if (mediaType === "text" && !String(valueFor(platform, "description")).trim()) errors.push("Add text for this post.");
    }
    if (platform === "instagram") {
      const caption = platformCaption(platform);
      if (caption.length > 2200) errors.push("Instagram captions must be 2,200 characters or fewer.");
      if (form.instagram.altText.length > 1000) errors.push("Instagram alt text must be 1,000 characters or fewer.");
      if (mediaType === "text") errors.push("Instagram posts require media.");
      if (media.some((item) => !supportsImageMimeType(platform, imageMimeFor(item.file))) && mediaType === "images") {
        errors.push("Instagram image posts require JPEG files.");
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
    }
    return errors;
  }

  const validationByPlatform = Object.fromEntries(
    selectedPlatforms.map((platform) => [platform, platformErrors(platform)]),
  ) as Partial<Record<CreatePlatform, string[]>>;
  const canPublish = selectedPlatforms.length > 0 &&
    !publishing &&
    selectedPlatforms.every((platform) => (validationByPlatform[platform] ?? []).length === 0);

  async function runMockPlatform(platform: CreatePlatform) {
    setResults((current) => ({ ...current, [platform]: { status: "uploading", error: "" } }));
    try {
      await delay(1000);
      setResults((current) => ({ ...current, [platform]: { status: "processing", error: "" } }));
      await delay(1000);
      setResults((current) => ({ ...current, [platform]: { status: "published", error: "" } }));
    } catch (error) {
      setResults((current) => ({
        ...current,
        [platform]: {
          status: "failed",
          error: error instanceof Error ? error.message : "The mock publish failed.",
        },
      }));
    }
  }

  async function confirmPublish() {
    setConfirmOpen(false);
    setPublishing(true);
    setResults(Object.fromEntries(
      selectedPlatforms.map((platform) => [platform, { status: "waiting", error: "" }]),
    ) as Partial<Record<CreatePlatform, PlatformResult>>);
    try {
      await Promise.all(selectedPlatforms.map((platform) => runMockPlatform(platform)));
    } finally {
      setPublishing(false);
    }
  }

  async function retryPlatform(platform: CreatePlatform) {
    await runMockPlatform(platform);
  }

  function togglePlatform(platform: CreatePlatform, value: boolean) {
    setSelected((current) => ({ ...current, [platform]: value }));
    setResults((current) => ({ ...current, [platform]: { status: "waiting", error: "" } }));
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
            <InfoLabel>Playlist</InfoLabel>
            <input value={form.youtube.playlist} onChange={(event) => patchForm((current) => ({ ...current, youtube: { ...current.youtube, playlist: event.target.value } }))} className={textFieldClass} placeholder="Optional playlist name" />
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
                  const thumbnailLimit = createPlatforms.youtube.limits.thumbnailBytes ?? 0;
                  if (file && file.size > thumbnailLimit) {
                    setMediaError(`The YouTube thumbnail must be no larger than ${formatBytes(thumbnailLimit)}.`);
                  } else {
                    setMediaError("");
                    setThumbnail(file);
                  }
                  event.target.value = "";
                }}
                className="sr-only"
              />
              <button type="button" onClick={() => thumbnailInput.current?.click()} className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] px-3 py-2 text-xs font-semibold hover:bg-[var(--surface-muted)]">
                <ImagePlus className="h-4 w-4" /> {thumbnail ? thumbnail.name : "Choose JPEG/PNG thumbnail"}
              </button>
              <p className="mt-1 text-[11px] text-[var(--muted)]">Up to {formatBytes(createPlatforms.youtube.limits.thumbnailBytes ?? 0)}.</p>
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
          {renderOverrideText(platform, "description", "Post text", text, undefined, true, (value) => updateOverride(platform, "description", value))}
          {mediaType === "video" && renderOverrideText(platform, "title", "Video title", videoTitle, undefined, false, (value) => updateOverride(platform, "title", value))}
        </>
      );
    }
    if (platform === "instagram") {
      const caption = platformCaption(platform);
      return (
        <>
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
    return (
      <>
        <div className="flex items-center justify-between">
          <p className="text-xs text-[var(--muted)]">Adapt the common information for TikTok.</p>{adapt}
        </div>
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
            <option>Only me</option>
            <option>Friends</option>
            <option>Everyone</option>
          </select>
        </label>
        <div className="space-y-1">
          <Toggle label="Allow comments" checked={form.tiktok.allowComments} onChange={(value) => patchForm((current) => ({ ...current, tiktok: { ...current.tiktok, allowComments: value } }))} />
          <Toggle label="Allow duet" checked={form.tiktok.allowDuet} onChange={(value) => patchForm((current) => ({ ...current, tiktok: { ...current.tiktok, allowDuet: value } }))} />
          <Toggle label="Allow stitch" checked={form.tiktok.allowStitch} onChange={(value) => patchForm((current) => ({ ...current, tiktok: { ...current.tiktok, allowStitch: value } }))} />
          <Toggle label="Commercial content disclosure" checked={form.tiktok.commercialContent} onChange={(value) => patchForm((current) => ({ ...current, tiktok: { ...current.tiktok, commercialContent: value } }))} />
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
          <Link href="/profile#profile-connections" className="text-xs font-semibold text-emerald-700 underline underline-offset-2 dark:text-emerald-300">
            Manage connections
          </Link>
        </header>

        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.05fr)_minmax(360px,0.95fr)]">
          <section className="space-y-4">
            <section className="app-card p-4 sm:p-5" aria-labelledby="create-media-heading">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div>
                  <h2 id="create-media-heading" className="font-semibold">Media</h2>
                  <p className="mt-0.5 text-xs text-[var(--muted)]">Optional. Add a video, images, or publish text only.</p>
                </div>
                {media.length > 0 && (
                  <button type="button" onClick={() => {
                    mediaUrls.current.forEach((url) => URL.revokeObjectURL(url));
                    mediaUrls.current = [];
                    setMedia([]);
                    setThumbnail(null);
                    setResults({});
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
                    <article key={`${item.file.name}-${item.file.lastModified}`} className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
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
              <label className="block">
                <InfoLabel counter={`${form.common.notes.length}/300`}>Topic or notes for AI</InfoLabel>
                <textarea
                  value={form.common.notes}
                  maxLength={300}
                  onChange={(event) => patchForm((current) => ({ ...current, common: { ...current.common, notes: event.target.value } }))}
                  rows={2}
                  className={textFieldClass}
                  placeholder="Add factual context to guide suggestions."
                />
                <span className="mt-1 block text-[11px] text-[var(--muted)]">AI receives these notes and your common text, never the media file.</span>
              </label>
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
              {aiError && <p role="alert" className="break-words text-xs text-rose-700 dark:text-rose-300">{aiError}</p>}
            </section>

            <section className="app-card p-4 sm:p-5" aria-labelledby="platforms-heading">
              <div className="mb-3">
                <h2 id="platforms-heading" className="font-semibold">Platforms</h2>
                <p className="mt-0.5 text-xs text-[var(--muted)]">Only media-compatible platforms are listed.</p>
              </div>
              {connectionsError && <p role="alert" className="mb-3 break-words text-xs text-rose-700 dark:text-rose-300">{connectionsError}</p>}
              <div className="divide-y divide-[var(--border)]">
                {mediaCandidates.map((platform) => (
                  <div key={platform} className="py-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold">{createPlatforms[platform].name}</p>
                        <p className="text-xs text-[var(--muted)]">
                          {connectionsLoaded
                            ? connected(platform)
                              ? connections.find((item) => item.platform === platform)?.accountName || "Connected"
                              : "Not connected"
                            : "Checking connection..."}
                        </p>
                      </div>
                      {connectionsLoaded && connected(platform) ? (
                        <Toggle
                          label={`Publish to ${createPlatforms[platform].name}`}
                          checked={selected[platform]}
                          onChange={(value) => togglePlatform(platform, value)}
                        />
                      ) : connectionsLoaded ? (
                        <Link href={createPlatforms[platform].connectHref} className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-semibold hover:bg-[var(--surface-muted)]">
                          Connect <ChevronDown className="h-3.5 w-3.5 -rotate-90" />
                        </Link>
                      ) : (
                        <span className="h-6 w-11 animate-pulse rounded-full bg-[var(--surface-muted)]" />
                      )}
                    </div>
                    {selected[platform] && connected(platform) && (
                      <>
                        <details className="group mt-3 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]">
                          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2.5 text-sm font-semibold">
                            Platform settings
                            <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />
                          </summary>
                          <div className="space-y-4 border-t border-[var(--border)] p-3">
                            {renderPlatformSettings(platform)}
                          </div>
                        </details>
                        {(validationByPlatform[platform] ?? platformErrors(platform)).length > 0 && (
                          <ul className="mt-2 space-y-1 text-xs text-amber-700 dark:text-amber-300">
                            {(validationByPlatform[platform] ?? platformErrors(platform)).map((message) => <li key={message}>• {message}</li>)}
                          </ul>
                        )}
                      </>
                    )}
                  </div>
                ))}
              </div>
              <p className="mt-3 text-[11px] text-[var(--muted)]">
                Not available for this media: {createPlatformNames.filter((platform) => !mediaCandidates.includes(platform)).map((platform) => `${createPlatforms[platform].name} (${mediaUnavailableReason(platform, media)})`).join(", ") || "none"}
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
                  {media.length === 0 ? "Text only" : `${media.length} ${mediaType === "video" ? "video" : `image${media.length === 1 ? "" : "s"}`}`}
                  {" · "}
                  {selectedPlatforms.length ? selectedPlatforms.map((platform) => createPlatforms[platform].name).join(", ") : "No platforms selected"}
                </p>
              </div>
              {selectedPlatforms.length > 0 && (
                <div className="mt-3 space-y-2">
                  {selectedPlatforms.map((platform) => {
                    const result = results[platform] ?? { status: "waiting" as const, error: "" };
                    return (
                      <div key={platform} className="rounded-lg border border-[var(--border)] p-3">
                        <div className="flex items-center justify-between gap-2 text-sm">
                          <span className="font-semibold">{createPlatforms[platform].name}</span>
                          <span className={`inline-flex items-center gap-1.5 text-xs ${result.status === "failed" ? "text-rose-700 dark:text-rose-300" : result.status === "published" ? "text-emerald-700 dark:text-emerald-300" : "text-[var(--muted)]"}`}>
                            {result.status === "uploading" || result.status === "processing"
                              ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                              : result.status === "published"
                                ? <Check className="h-3.5 w-3.5" />
                                : result.status === "failed"
                                  ? <AlertCircle className="h-3.5 w-3.5" />
                                  : <Clock3 className="h-3.5 w-3.5" />}
                            {result.status[0].toLocaleUpperCase() + result.status.slice(1)}
                          </span>
                        </div>
                        {result.status === "published" && (
                          <a href="#create-preview" onClick={() => setPreviewPlatform(platform)} className="mt-1 inline-block text-xs font-semibold text-emerald-700 underline underline-offset-2 dark:text-emerald-300">
                            View preview
                          </a>
                        )}
                        {result.status === "failed" && (
                          <div className="mt-2 flex items-center gap-3 text-xs">
                            <button type="button" aria-expanded={detailsOpen[platform] === true} onClick={() => setDetailsOpen((current) => ({ ...current, [platform]: !current[platform] }))} className="font-semibold underline underline-offset-2">Details</button>
                            <button type="button" onClick={() => void retryPlatform(platform)} disabled={publishing} className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-300">
                              <RefreshCw className="h-3 w-3" /> Retry
                            </button>
                            {detailsOpen[platform] && <p className="break-words text-[var(--muted)]">{result.error}</p>}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              <button
                type="button"
                onClick={() => setConfirmOpen(true)}
                disabled={!canPublish}
                className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {publishing && <LoaderCircle className="h-4 w-4 animate-spin" />}
                Publish
              </button>
              <p className="mt-2 text-center text-[11px] text-[var(--muted)]">
                Dry run only: each selected platform waits 2 seconds. Nothing will be uploaded or published.
              </p>
              {!connectionsLoaded && <p role="status" className="mt-2 text-center text-xs text-[var(--muted)]">Checking connected accounts...</p>}
            </section>
          </aside>
        </div>
      </div>

      {confirmOpen && (
        <div className="fixed inset-0 z-[80] grid place-items-center bg-slate-950/50 p-4" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) setConfirmOpen(false); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="publish-confirm-title" className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 text-[var(--foreground)] shadow-2xl">
            <h2 id="publish-confirm-title" className="text-lg font-bold">
              Publish to {selectedPlatforms.map((platform) => createPlatforms[platform].name).join(", ")} now?
            </h2>
            <p className="mt-2 text-sm text-[var(--muted)]">This is a mocked dry run. No media or post data is sent to any platform.</p>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setConfirmOpen(false)} className="rounded-lg border border-[var(--border)] px-3 py-2 text-sm font-semibold hover:bg-[var(--surface-muted)]">Cancel</button>
              <button type="button" onClick={() => void confirmPublish()} className="rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-800">Confirm dry run</button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
