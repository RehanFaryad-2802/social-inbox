"use client";

import { useEffect, useState } from "react";
import { UserRound } from "lucide-react";

const avatarColors = [
  "bg-blue-100 text-blue-700",
  "bg-violet-100 text-violet-700",
  "bg-emerald-100 text-emerald-700",
  "bg-amber-100 text-amber-700",
  "bg-rose-100 text-rose-700",
  "bg-cyan-100 text-cyan-700",
  "bg-fuchsia-100 text-fuchsia-700",
  "bg-orange-100 text-orange-700",
];

function colorForName(name: string) {
  let hash = 0;
  for (const character of name.toLocaleLowerCase()) {
    hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  }
  return avatarColors[hash % avatarColors.length];
}

export default function Avatar({
  name,
  src,
  className = "h-8 w-8 text-xs",
}: {
  name: string;
  src?: string;
  className?: string;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [avatarStyle, setAvatarStyle] = useState("initials");
  useEffect(() => {
    const updateStyle = () => {
      const value = window.localStorage.getItem("social-inbox-avatar-style");
      setAvatarStyle(value === "icon" || value === "colorful" ? value : "initials");
    };
    updateStyle();
    window.addEventListener("social-inbox-avatar-style-change", updateStyle);
    window.addEventListener("storage", updateStyle);
    return () => {
      window.removeEventListener("social-inbox-avatar-style-change", updateStyle);
      window.removeEventListener("storage", updateStyle);
    };
  }, []);
  const trimmedName = name.trim();
  const imageFailed = Boolean(src) && failedSrc === src;
  const fallbackColor = avatarStyle === "colorful"
    ? colorForName(trimmedName)
    : "bg-slate-100 text-slate-600";

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold ${fallbackColor} ${className}`}
      aria-label={trimmedName || "User"}
    >
      {src && !imageFailed ? (
        <img
          src={src}
          alt=""
          className="h-full w-full object-cover"
          onError={() => setFailedSrc(src ?? null)}
        />
      ) : avatarStyle === "icon" || !trimmedName ? (
        <UserRound className="h-1/2 w-1/2" aria-hidden="true" />
      ) : trimmedName ? (
        trimmedName.charAt(0).toLocaleUpperCase()
      ) : null}
    </span>
  );
}
