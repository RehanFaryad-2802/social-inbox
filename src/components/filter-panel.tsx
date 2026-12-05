"use client";

import type { ReactNode } from "react";
import { X } from "lucide-react";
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
    <div className="app-card space-y-2 p-2">
      <header className="flex items-center justify-between border-b border-[var(--border)] pb-1.5">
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

      <div className="grid grid-cols-2 gap-2">
        <DropdownCard {...date} />
        <DropdownCard {...sort} />
      </div>

      <section className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-1.5">
        <p className="mb-1.5 text-[10px] font-semibold text-[var(--muted)]">{defaultLabel}</p>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            disabled={savingDefault}
            onClick={onSaveAsDefault}
            className="h-[30px] rounded-md border border-[var(--border)] px-1 text-[11px] font-semibold text-[var(--foreground)] disabled:opacity-50"
          >
            {savingDefault ? "Saving..." : "Save as default"}
          </button>
          <button
            type="button"
            onClick={onResetToDefault}
            className="h-[30px] rounded-md border border-[var(--border)] px-1 text-[11px] font-semibold text-[var(--foreground)]"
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
    <label className="min-w-0 rounded-md border border-[var(--border)] bg-[var(--surface)] p-1.5">
      <span className="mb-1 block border-b border-[var(--border)] pb-1 text-[10px] font-bold uppercase tracking-wide text-[var(--muted)]">
        {title}
      </span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-[30px] w-full min-w-0 rounded border border-[var(--border)] bg-[var(--surface)] px-1 text-[13px] font-normal text-[var(--foreground)]"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}{option.count === undefined ? "" : ` (${option.count})`}
          </option>
        ))}
      </select>
    </label>
  );
}
