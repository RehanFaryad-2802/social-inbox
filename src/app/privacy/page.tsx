import type { Metadata } from "next";
import Link from "next/link";
import { geminiAiConsentText } from "@/lib/ai-consent";

export const metadata: Metadata = {
  title: "Privacy Policy | Social Inbox",
  description: "Privacy information for Social Inbox.",
};

export default function PrivacyPage() {
  return (
    <main className="min-h-screen bg-[var(--background)] px-4 py-10 text-[var(--foreground)]">
      <article className="mx-auto max-w-3xl rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-sm sm:p-10">
        <Link href="/" className="text-sm font-semibold text-[var(--muted)] hover:text-[var(--foreground)]">
          Social Inbox
        </Link>
        <h1 className="mt-4 text-3xl font-bold">Privacy Policy</h1>
        <p className="mt-2 text-sm text-[var(--muted)]">Last updated: November 23, 2026</p>

        <div className="mt-8 space-y-6 text-sm leading-7 text-[var(--foreground)]">
          <section>
            <h2 className="text-lg font-semibold">What Social Inbox does</h2>
            <p className="mt-2">
              Social Inbox lets its owner view and reply to their own YouTube,
              Facebook, and Instagram comments and messages in one inbox.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold">Accounts and information</h2>
            <p className="mt-2">
              The app only accesses the social accounts and information that the
              owner authorizes by connecting an account. Social Inbox stores
              connected account tokens encrypted. It does not sell data or share
              it with third parties for advertising. Data is used to provide the
              inbox and send replies through the connected social platforms.
              Post, comment, and message content may be cached privately in the
              app&apos;s server database and in this browser to make loading
              faster and support brief offline use. Message text in the server
              cache is encrypted. The server cache is kept for the period you
              choose in Settings (1, 7, or 30 days, or until you clear it);
              browser cache expires after 24 hours. You can turn caching off or
              clear it from Settings.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold">Post media and publishing</h2>
            <p className="mt-2">
              When you choose to publish, media is uploaded directly to a private
              storage bucket and temporarily retained for processing and retries.
              Media is deleted when all selected targets publish successfully,
              or within 24 hours of upload. A short-lived, job-bound URL lets the
              selected platform retrieve the media; it expires after one hour.
              The optional Dry run setting uses mock publishers and does not send
              media or posts to social platforms.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold">Your choices and deletion</h2>
            <p className="mt-2">
              The owner can disconnect any connected account from the
              Connections page. To request deletion of data associated with the
              app, email{" "}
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
            <h2 className="text-lg font-semibold">AI reply suggestions and data processors</h2>
            <p className="mt-2">
              AI reply suggestions are optional and off by default. {geminiAiConsentText}
              {" "}If the service is configured to use Anthropic, the selected conversation text is sent to Anthropic&apos;s API instead.
              Google&apos;s Gemini API is the default AI data processor; Anthropic&apos;s API is an alternative processor.
              The selected conversation and saved AI reply style preferences are sanitized before being sent. Email addresses, phone numbers, links, and token-like values are redacted; account tokens and identifiers are not sent.
              The style preview sends only a made-up YouTube comment and the style preferences being tested.
              Social Inbox does not log conversation text or style preferences and keeps generated replies in its private server cache for up to 10 minutes.
            </p>
            <p className="mt-2">
              Create-post AI suggestions send only your text notes, current text
              fields, target platform, media type, and saved AI style preferences
              to the configured AI provider. Media files are never sent to AI.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-semibold">Contact</h2>
            <p className="mt-2">
              Questions about this policy can be sent to{" "}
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
          <Link href="/terms" className="text-[var(--muted)] hover:text-[var(--foreground)]">
            Terms of Service
          </Link>
          <Link href="/" className="text-[var(--muted)] hover:text-[var(--foreground)]">
            Inbox
          </Link>
        </nav>
      </article>
    </main>
  );
}
