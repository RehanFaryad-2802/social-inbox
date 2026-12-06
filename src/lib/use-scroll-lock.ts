"use client";

import { useEffect } from "react";

let activeScrollLocks = 0;
let originalBodyOverflow = "";
let originalDocumentOverflow = "";

export function useScrollLock(locked: boolean) {
  useEffect(() => {
    if (!locked) return;

    if (activeScrollLocks === 0) {
      originalBodyOverflow = document.body.style.overflow;
      originalDocumentOverflow = document.documentElement.style.overflow;
      document.body.style.overflow = "hidden";
      document.documentElement.style.overflow = "hidden";
    }
    activeScrollLocks += 1;

    return () => {
      activeScrollLocks = Math.max(0, activeScrollLocks - 1);
      if (activeScrollLocks === 0) {
        document.body.style.overflow = originalBodyOverflow;
        document.documentElement.style.overflow = originalDocumentOverflow;
      }
    };
  }, [locked]);
}
