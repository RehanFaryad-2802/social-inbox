"use client";

import type { ReactNode } from "react";
import { ChevronDown, X } from "lucide-react";
import NoticeInfo from "@/components/notice-info";
import { getNoticeById } from "@/lib/notices";

export type FilterPanelOption = {
  value: string;
  label: string;
  count?: number;
  disabled?: boolean;
};

export type FilterPanelSection = {
  title: string;
  value: string;
  options: FilterPanelOption[];
  onChange: (value: string) => void;
};

export type FilterPanelDropdown = {
  title: string;
  value: string;
  options: ReadonlyArray<FilterPanelOption>;
  onChange: (value: string) => void;
};

export default function FilterPanel({
  sections,
  date,
  sort,
  defaultLabel,
  savingDefault,
  defaultError,
  onSaveAsDefault,
  onResetToDefault,
  onClose,
  children,
}: {
  sections: FilterPanelSection[];
  date: FilterPanelDropdown;
  sort: FilterPanelDropdown;
  defaultLabel: string;
  savingDefault: boolean;
  defaultError: string;
  onSaveAsDefault: () => void;
  onResetToDefault: () => void;
  onClose?: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="app-card space-y-3 p-3">
      <header className="flex items-center justify-between">
        <h2 className="text-sm font-bold text-[var(--foreground)]">Filters</h2>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close filters"
            className="rounded-md p-1 text-[var(--muted)] hover:bg-[var(--surface-muted)]"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </header>

      {sections.map((section) => (
        <DropdownCard key={section.title} {...section} />
      ))}

      {children}

      <div className="grid grid-cols-2 gap-3">
        <DropdownCard {...date} />
        <DropdownCard {...sort} />
      </div>

      <section className="space-y-2">
        <p className="inline-flex rounded-full bg-[var(--surface-muted)] px-2 py-1 text-[10px] font-semibold text-[var(--muted)]">
          {defaultLabel}
        </p>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={savingDefault}
            onClick={onSaveAsDefault}
            className="h-9 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-[11px] font-semibold text-[var(--foreground)] shadow-sm transition-colors hover:bg-[var(--surface-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--surface)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {savingDefault ? "Saving..." : "Save as default"}
          </button>
          <button
            type="button"
            onClick={onResetToDefault}
            className="h-9 rounded-lg bg-[var(--surface-muted)] px-2 text-[11px] font-semibold text-[var(--foreground)] transition-colors hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2"
          >
            Reset to default
          </button>
        </div>
        {defaultError === getNoticeById("settings-device-only").message ? (
          <div role="status" className="mt-1.5"><NoticeInfo noticeId="settings-device-only" /></div>
        ) : defaultError ? (
          <p role="status" className="mt-1.5 break-words text-[11px] text-amber-700">{defaultError}</p>
        ) : null}
      </section>
    </div>
  );
}

function DropdownCard({ title, value, options, onChange }: FilterPanelDropdown) {
  return (
    <label className="block min-w-0">
      <span className="mb-1.5 block text-[10px] font-bold uppercase tracking-wide text-[var(--muted)]">
        {title}
      </span>
      <span className="relative block">
        <select
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="h-10 w-full min-w-0 appearance-none rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 pr-9 text-[13px] font-medium text-[var(--foreground)] shadow-sm transition-colors hover:bg-[var(--surface-muted)] focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
        >
          {options.map((option) => (
            <option key={option.value} value={option.value} disabled={option.disabled} className="bg-[var(--surface)] text-[var(--foreground)]">
              {option.label}{option.count === undefined ? "" : ` (${option.count})`}
            </option>
          ))}
        </select>
        <ChevronDown
          aria-hidden="true"
          className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--foreground)]"
        />
      </span>
    </label>
  );
}
