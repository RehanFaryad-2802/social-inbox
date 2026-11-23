import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Terms of Service | Social Inbox",
  description: "Terms for using Social Inbox.",
};

export default function TermsPage() {
  return (
    <main className="min-h-screen bg-[var(--background)] px-4 py-10 text-[var(--foreground)]">
      <article className="mx-auto max-w-3xl rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-sm sm:p-10">
        <Link href="/" className="text-sm font-semibold text-[var(--muted)] hover:text-[var(--foreground)]">
          Social Inbox
        </Link>
        <h1 className="mt-4 text-3xl font-bold">Terms of Service</h1>
        <p className="mt-2 text-sm text-[var(--muted)]">Last updated: November 23, 2026</p>

        <div className="mt-8 space-y-6 text-sm leading-7 text-[var(--foreground)]">
          <section>
            <h2 className="text-lg font-semibold">Using Social Inbox</h2>
            <p className="mt-2">
              Social Inbox lets its owner view and reply to their own YouTube,
              Facebook, and Instagram comments and messages in one inbox. You
              may connect only accounts you own or are authorized to manage.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold">Connected accounts</h2>
            <p className="mt-2">
              Social Inbox only accesses connected accounts that the owner
              authorizes. You can disconnect an account at any time from the
              Connections page. Use of each social platform remains subject to
              that platform&apos;s terms and policies.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold">Data and deletion requests</h2>
            <p className="mt-2">
              Connected account tokens are stored encrypted. Social Inbox does
              not sell data or share it with third parties for advertising. To
              request deletion of data associated with the app, email{" "}
              <a
                href="mailto:rehanfaryad2802@gmail.com"
                className="font-semibold underline underline-offset-2"
              >
                rehanfaryad2802@gmail.com
              </a>
              .
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold">Contact</h2>
            <p className="mt-2">
              For questions about these terms, email{" "}
              <a
                href="mailto:rehanfaryad2802@gmail.com"
                className="font-semibold underline underline-offset-2"
              >
                rehanfaryad2802@gmail.com
              </a>
              .
            </p>
          </section>
        </div>

        <nav className="mt-10 flex gap-4 border-t border-[var(--border)] pt-5 text-sm font-semibold">
          <Link href="/privacy" className="text-[var(--muted)] hover:text-[var(--foreground)]">
            Privacy Policy
          </Link>
          <Link href="/" className="text-[var(--muted)] hover:text-[var(--foreground)]">
            Inbox
          </Link>
        </nav>
      </article>
    </main>
  );
}
