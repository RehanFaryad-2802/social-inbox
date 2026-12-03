import type { Metadata } from "next";
import Link from "next/link";
import SectionPageHeader from "@/components/section-page-header";

export const metadata: Metadata = {
  title: "Help | Social Inbox",
  description: "Help and frequently asked questions for Social Inbox.",
};

const questions = [
  {
    question: "How do I connect a social account?",
    answer: (
      <>
        Open your account menu, choose <Link href="/profile" className="font-semibold underline underline-offset-2">Profile</Link>, then select Connect next to a platform. Sign in with that platform and approve the requested permissions.
      </>
    ),
  },
  {
    question: "Why do Instagram direct-message replies have a 24-hour limit?",
    answer: (
      <>
        Instagram&apos;s messaging API generally allows replies to a person&apos;s message for 24 hours after their last message. This is a Meta messaging policy, not a Social Inbox setting. Check the original conversation in Instagram if it is outside that window.
      </>
    ),
  },
  {
    question: "How do I clear the cache?",
    answer: (
      <>
        Go to <Link href="/settings" className="font-semibold underline underline-offset-2">Settings</Link>, open Cache, and choose Clear cache. You can also disable caching or change its retention period there.
      </>
    ),
  },
  {
    question: "How do I delete my data?",
    answer: (
      <>
        Open <Link href="/data-deletion" className="font-semibold underline underline-offset-2">Data deletion</Link> for instructions on disconnecting accounts and requesting deletion.
      </>
    ),
  },
];

export default function HelpPage() {
  return (
    <main className="min-h-screen bg-[var(--background)] pb-8 text-[var(--foreground)]">
      <SectionPageHeader title="Help" />
      <div className="mx-auto max-w-3xl space-y-4 px-3 sm:px-5">
        <section className="app-card p-4 sm:p-5">
          <h2 className="text-base font-bold">Frequently asked questions</h2>
          <div className="mt-3 divide-y divide-[var(--border)]">
            {questions.map(({ question, answer }) => (
              <article key={question} className="py-4 first:pt-1 last:pb-1">
                <h3 className="font-semibold">{question}</h3>
                <p className="mt-1 break-words text-sm leading-6 text-[var(--muted)]">{answer}</p>
              </article>
            ))}
          </div>
        </section>
        <section className="app-card p-4 sm:p-5">
          <h2 className="text-base font-bold">Contact</h2>
          <p className="mt-2 text-sm text-[var(--muted)]">
            Need more help? Email{" "}
            <a href="mailto:rehanfaryad2802@gmail.com" className="break-all font-semibold text-[var(--foreground)] underline underline-offset-2">
              rehanfaryad2802@gmail.com
            </a>
            .
          </p>
        </section>
      </div>
    </main>
  );
}
