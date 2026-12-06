"use client";

import { useMemo, useState } from "react";
import { Info, Search } from "lucide-react";
import PlatformIcon from "@/components/platform-icon";
import SectionPageHeader from "@/components/section-page-header";
import { notices, type NoticeCategory, type NoticePlatform } from "@/lib/notices";

const categories: NoticeCategory[] = ["Limits", "Connection", "Storage", "Data"];

const platformLabels: Record<NoticePlatform, string> = {
  youtube: "YouTube",
  facebook: "Facebook",
  instagram: "Instagram",
  tiktok: "TikTok",
  gmail: "Gmail",
  General: "General",
};

export default function NoticesPage() {
  const [search, setSearch] = useState("");
  const filteredNotices = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    if (!query) return notices;
    return notices.filter((notice) =>
      `${notice.platform} ${notice.category} ${notice.title} ${notice.message}`
        .toLocaleLowerCase()
        .includes(query),
    );
  }, [search]);

  return (
    <main className="min-h-screen bg-[var(--background)] text-[var(--foreground)]">
      <SectionPageHeader title="Notices & Info" />
      <div className="mx-auto max-w-4xl space-y-6 px-3 pb-10 sm:px-5">
        <p className="status-banner status-banner-info rounded-xl px-4 py-3 text-sm">
          Plans are a demo. No billing and no plan limits are enforced yet.
        </p>
        <label className="relative block">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search notices"
            aria-label="Search notices"
            className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] py-2.5 pl-10 pr-3 text-sm text-[var(--foreground)] outline-none placeholder:text-[var(--muted)] focus:border-emerald-600"
          />
        </label>

        {categories.map((category) => {
          const categoryNotices = filteredNotices.filter((notice) => notice.category === category);
          if (categoryNotices.length === 0) return null;
          return (
            <section key={category} aria-labelledby={`notices-${category.toLowerCase()}`}>
              <h2
                id={`notices-${category.toLowerCase()}`}
                className="mb-3 text-base font-bold"
              >
                {category}
              </h2>
              <div className="grid gap-3 md:grid-cols-2">
                {categoryNotices.map((notice) => (
                  <article
                    key={notice.id}
                    className="app-card min-w-0 p-4"
                  >
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] px-2.5 py-1 text-xs font-semibold">
                        {notice.platform === "General" ? (
                          <Info className="h-4 w-4 text-[var(--muted)]" aria-hidden="true" />
                        ) : (
                          <PlatformIcon platform={notice.platform} className="h-4 w-4" />
                        )}
                        {platformLabels[notice.platform]}
                      </span>
                      <span className="text-[11px] font-medium text-[var(--muted)]">
                        {notice.category}
                      </span>
                    </div>
                    <h3 className="text-sm font-semibold">{notice.title}</h3>
                    <p className="mt-1 break-words text-sm leading-6 text-[var(--muted)]">
                      {notice.message}
                    </p>
                  </article>
                ))}
              </div>
            </section>
          );
        })}

        {filteredNotices.length === 0 && (
          <p role="status" className="app-card px-4 py-8 text-center text-sm text-[var(--muted)]">
            No notices match your search.
          </p>
        )}
      </div>
    </main>
  );
}
