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
  options: ReadonlyArray<{ value: string; label: string }>;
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
        <section
          key={section.title}
          className="min-w-0 rounded-md border border-[var(--border)] bg-[var(--surface)] p-1.5"
        >
          <h3 className="mb-1.5 border-b border-[var(--border)] pb-1 text-[10px] font-bold uppercase tracking-wide text-[var(--muted)]">
            {section.title}
          </h3>
          <div className="flex flex-wrap gap-1">
            {section.options.map((option) => {
              const selected = section.value === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  disabled={option.disabled}
                  onClick={() => section.onChange(option.value)}
                  aria-pressed={selected}
                  className={`inline-flex h-[30px] items-center gap-1 rounded-full border px-2 text-[13px] leading-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 disabled:cursor-not-allowed disabled:opacity-45 ${
                    selected
                      ? "border-[var(--filter-selected-background)] bg-[var(--filter-selected-background)] text-[var(--filter-selected-foreground)]"
                      : "border-[var(--border)] bg-[var(--surface)] text-[var(--foreground)] hover:bg-[var(--surface-muted)]"
                  }`}
                >
                  <span>{option.label}</span>
                  {option.count !== undefined && (
                    <span className={selected ? "opacity-75" : "text-[var(--muted)]"}>
                      {option.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>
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
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </select>
    </label>
  );
}
