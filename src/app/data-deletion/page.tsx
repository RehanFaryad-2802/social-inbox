import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Data Deletion | Social Inbox",
  description: "How to disconnect accounts and request deletion of your Social Inbox data.",
};

export default function DataDeletionPage() {
  return (
    <main className="min-h-screen bg-[var(--background)] px-4 py-10 text-[var(--foreground)]">
      <article className="mx-auto max-w-3xl rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-sm sm:p-10">
        <Link href="/" className="text-sm font-semibold text-[var(--muted)] hover:text-[var(--foreground)]">
          Social Inbox
        </Link>
        <h1 className="mt-4 text-3xl font-bold">Delete your data</h1>
        <p className="mt-2 text-sm text-[var(--muted)]">
          You can disconnect social accounts or ask us to delete all your Social Inbox data.
        </p>

        <div className="mt-8 space-y-6 text-sm leading-7 text-[var(--foreground)]">
          <section>
            <h2 className="text-lg font-semibold">Disconnect a social account</h2>
            <p className="mt-2">
              Go to{" "}
              <Link href="/connections" className="font-semibold underline underline-offset-2">
                Manage connections
              </Link>{" "}
              and click <strong>Disconnect</strong> for each platform you want to remove. This
              removes that platform&apos;s saved access tokens from Social Inbox.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold">Delete everything</h2>
            <p className="mt-2">
              To delete your Social Inbox account and all its data, including saved replies and
              read, starred, and done states, email{" "}
              <a
                href="mailto:rehanfaryad2802@gmail.com?subject=Delete%20my%20data"
                className="font-semibold underline underline-offset-2"
              >
                rehanfaryad2802@gmail.com
              </a>{" "}
              with the subject <strong>Delete my data</strong>. We will delete your data within
              7 days.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold">Cached data</h2>
            <p className="mt-2">
              Social Inbox may keep an encrypted server cache of posts, comments,
              and messages for the time selected in Settings (1, 7, or 30 days,
              or until cleared). A browser cache expires after 24 hours. Use
              Settings to clear either cache or turn caching off. Disconnecting
              a platform also removes that platform&apos;s server cache.
              AI reply suggestions are cached for up to 10 minutes; the cache
              contains generated drafts, not the original conversation text.
              A deletion request also covers AI drafts, account settings, and
              request-limit records.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold">Remove Social Inbox from your platform settings</h2>
            <p className="mt-2">
              You can also remove the app from Facebook under <strong>Settings → Apps and websites</strong>{" "}
              (or <strong>Business integrations</strong>), and from Google at{" "}
              <a
                href="https://myaccount.google.com/permissions"
                target="_blank"
                rel="noreferrer"
                className="font-semibold underline underline-offset-2"
              >
                myaccount.google.com/permissions
              </a>
              .
            </p>
          </section>
        </div>

        <nav className="mt-10 flex gap-4 border-t border-[var(--border)] pt-5 text-sm font-semibold">
          <Link href="/privacy" className="text-[var(--muted)] hover:text-[var(--foreground)]">
            Privacy Policy
          </Link>
          <Link href="/terms" className="text-[var(--muted)] hover:text-[var(--foreground)]">
            Terms of Service
          </Link>
        </nav>
      </article>
    </main>
  );
}
