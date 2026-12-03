"use client";

import { useId, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { MoreHorizontal } from "lucide-react";
import type { ReactNode } from "react";

type DropdownMenuProps = {
  label: string;
  children: ReactNode;
  closeKey?: string;
  className?: string;
  triggerClassName?: string;
  containerClassName?: string;
};

type MenuPosition = {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
};

export default function DropdownMenu({
  label,
  children,
  closeKey,
  className = "",
  triggerClassName = "",
  containerClassName = "inline-flex shrink-0",
}: DropdownMenuProps) {
  const id = useId();
  const pathname = usePathname();
  const closeContext = useRef({ pathname, closeKey });
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<MenuPosition | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  function close(restoreFocus = false) {
    setOpen(false);
    if (restoreFocus) requestAnimationFrame(() => triggerRef.current?.focus());
  }

  function measureMenu() {
    const trigger = triggerRef.current;
    const menu = menuRef.current;
    if (!trigger || !menu) return;

    const margin = 8;
    const width = Math.min(224, window.innerWidth - margin * 2);
    const maxHeight = Math.max(120, window.innerHeight - margin * 2);
    const height = Math.min(menu.scrollHeight, maxHeight);
    const triggerRect = trigger.getBoundingClientRect();
    const placeAbove =
      triggerRect.bottom + height + margin > window.innerHeight &&
      triggerRect.top > window.innerHeight - triggerRect.bottom;
    const top = placeAbove
      ? Math.max(margin, triggerRect.top - height - 4)
      : Math.min(triggerRect.bottom + 4, window.innerHeight - height - margin);
    const left = Math.max(
      margin,
      Math.min(triggerRect.right - width, window.innerWidth - width - margin),
    );
    setPosition({ top, left, width, maxHeight });
  }

  function toggle() {
    if (open) {
      close();
      return;
    }
    document.dispatchEvent(new CustomEvent("social-inbox:menu-open", { detail: id }));
    setPosition(null);
    setOpen(true);
  }

  useEffect(() => {
    const closeOtherMenus = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== id) setOpen(false);
    };
    document.addEventListener("social-inbox:menu-open", closeOtherMenus);
    return () => document.removeEventListener("social-inbox:menu-open", closeOtherMenus);
  }, [id]);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (
        target instanceof Node &&
        !triggerRef.current?.contains(target) &&
        !menuRef.current?.contains(target)
      ) {
        close();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close(true);
        return;
      }
      if (event.key === "Tab") {
        close();
        return;
      }

      const items = menuRef.current?.querySelectorAll<HTMLElement>(
        '[role="menuitem"]:not([aria-disabled="true"])',
      );
      if (!items?.length || !["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const currentIndex = Array.from(items).indexOf(document.activeElement as HTMLElement);
      const nextIndex = event.key === "Home"
        ? 0
        : event.key === "End"
          ? items.length - 1
          : (currentIndex + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      items[nextIndex]?.focus();
    };
    const onScroll = (event: Event) => {
      const target = event.target;
      if (!(target instanceof Node) || !menuRef.current?.contains(target)) close();
    };

    measureMenu();
    const focusFrame = requestAnimationFrame(() => {
      menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    });
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", measureMenu);

    return () => {
      cancelAnimationFrame(focusFrame);
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", measureMenu);
    };
  }, [open]);

  useEffect(() => {
    if (closeContext.current.pathname === pathname && closeContext.current.closeKey === closeKey) return;
    closeContext.current = { pathname, closeKey };
    const frame = requestAnimationFrame(() => setOpen(false));
    return () => cancelAnimationFrame(frame);
  }, [pathname, closeKey]);

  useEffect(() => {
    if (open && !position) {
      const frame = requestAnimationFrame(measureMenu);
      return () => cancelAnimationFrame(frame);
    }
  }, [open, position]);

  const menu = open && typeof document !== "undefined"
    ? createPortal(
        <div
          ref={menuRef}
          id={`${id}-menu`}
          role="menu"
          aria-label={label}
          onClick={(event) => {
            event.stopPropagation();
            close();
          }}
          className={`z-[100] overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1.5 text-[var(--foreground)] shadow-xl ${className}`}
          style={{
            position: "fixed",
            top: position?.top ?? 8,
            left: position?.left ?? 8,
            width: position?.width ?? 224,
            maxHeight: position?.maxHeight ?? "calc(100vh - 16px)",
            visibility: position ? "visible" : "hidden",
          }}
        >
          {children}
        </div>,
        document.body,
      )
    : null;

  return (
    <div className={containerClassName}>
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? `${id}-menu` : undefined}
        onClick={(event) => {
          event.stopPropagation();
          toggle();
        }}
        className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 ${triggerClassName}`}
      >
        <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
      </button>
      {menu}
    </div>
  );
}
