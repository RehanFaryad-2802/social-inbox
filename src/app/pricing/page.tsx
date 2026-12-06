"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { ArrowRight, Check, Minus, Sparkles, Star, Users } from "lucide-react";
import SectionPageHeader from "@/components/section-page-header";

type PlanFeature = {
  label: string;
  comingSoon?: boolean;
};

const plans: {
  id: "free" | "pro" | "team";
  name: string;
  monthlyPrice: number;
  yearlyPrice: number;
  description: string;
  features: PlanFeature[];
}[] = [
  {
    id: "free",
    name: "Free",
    monthlyPrice: 0,
    yearlyPrice: 0,
    description: "A simple way to bring your replies together.",
    features: [
      { label: "1 account per platform" },
      { label: "Unified inbox (DMs, comments, mail)" },
      { label: "Posts page" },
      { label: "Filters, read, star and done" },
      { label: "Saved replies" },
      { label: "AI reply drafts: limited tries" },
    ],
  },
  {
    id: "pro",
    name: "Pro",
    monthlyPrice: 9,
    yearlyPrice: 90,
    description: "For creators and businesses managing more replies.",
    features: [
      { label: "Everything in Free" },
      { label: "Up to 4 accounts per platform", comingSoon: true },
      { label: "AI reply drafts: 10 per hour" },
      { label: "Custom AI reply style" },
      { label: "Priority levels", comingSoon: true },
    ],
  },
  {
    id: "team",
    name: "Team",
    monthlyPrice: 29,
    yearlyPrice: 290,
    description: "More room for teams to work together.",
    features: [
      { label: "Everything in Pro" },
      { label: "5 or more accounts per platform, fair use", comingSoon: true },
      { label: "Higher AI draft limit" },
      { label: "Shared inbox and assignments", comingSoon: true },
      { label: "Reports and analytics", comingSoon: true },
    ],
  },
];

const comparisonRows: { feature: string; values: (string | boolean)[] }[] = [
  { feature: "Accounts per platform", values: ["1", "Up to 4", "5 or more"] },
  { feature: "AI reply drafts", values: ["Limited", "10 per hour", "Higher limit"] },
  { feature: "Custom AI style", values: [false, true, true] },
  { feature: "Priority levels", values: [false, true, true] },
  { feature: "Shared inbox", values: [false, false, true] },
  { feature: "Analytics", values: [false, false, true] },
];

const frequentlyAskedQuestions = [
  {
    question: "Is this a real payment?",
    answer: "No, this is a demo. No payment is taken.",
  },
  {
    question: "What counts as an account?",
    answer: "One login or Page per platform.",
  },
  {
    question: "Why do some features say Coming soon?",
    answer: "They are planned and not built yet.",
  },
  {
    question: "Can I cancel anytime?",
    answer: "Yes, once real billing exists.",
  },
];

function ComingSoonPill() {
  return (
    <span
      title="On our roadmap. Not available yet."
      aria-label="Coming soon. On our roadmap. Not available yet."
      tabIndex={0}
      className="ml-1.5 inline-flex shrink-0 rounded-full border border-[var(--border)] bg-[var(--surface-muted)] px-2 py-0.5 align-middle text-[10px] font-semibold text-[var(--muted)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
    >
      Coming soon
    </span>
  );
}

function DemoPaymentDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLElement>(null);
  const okButtonRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef(onClose);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    okButtonRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ));
      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [open]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-slate-950/60 p-4">
      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        tabIndex={-1}
        className="flex max-h-[calc(100dvh-32px)] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] text-[var(--foreground)] shadow-2xl"
      >
        <header className="shrink-0 border-b border-[var(--border)] px-5 py-4">
          <h2 id={titleId} className="text-lg font-bold">
            Payments are not enabled in this demo.
          </h2>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <p id={descriptionId} className="text-sm leading-6 text-[var(--muted)]">
            This page shows how the plans would work.
          </p>
        </div>
        <footer className="sticky bottom-0 flex shrink-0 justify-end border-t border-[var(--border)] bg-[var(--surface)] px-5 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          <button
            ref={okButtonRef}
            type="button"
            onClick={onClose}
            className="rounded-lg bg-emerald-700 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
          >
            OK
          </button>
        </footer>
      </section>
    </div>,
    document.body,
  );
}

export default function PricingPage() {
  const [yearly, setYearly] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);

  return (
    <main className="min-h-screen bg-[var(--background)] text-[var(--foreground)]">
      <SectionPageHeader title="Plans" />
      <div className="mx-auto max-w-7xl space-y-12 px-3 pb-12 sm:px-5 lg:px-8">
        <header className="mx-auto max-w-3xl pt-2 text-center">
          <p className="text-xs font-bold tracking-[0.2em] text-emerald-700 dark:text-emerald-300">
            PLANS
          </p>
          <h1 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">
            Choose the plan that fits you
          </h1>
          <p className="mt-3 text-base text-[var(--muted)] sm:text-lg">
            From one account to a whole team.
          </p>
          <p className="status-banner status-banner-warning mx-auto mt-5 max-w-2xl rounded-xl px-4 py-3 text-left text-sm">
            Demo page. No real payment is taken and prices are examples.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            <div className="inline-flex rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1" role="group" aria-label="Billing period">
              <button
                type="button"
                aria-pressed={!yearly}
                onClick={() => setYearly(false)}
                className={`rounded-lg px-4 py-2 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 ${
                  !yearly ? "bg-[var(--surface-muted)] text-[var(--foreground)]" : "text-[var(--muted)]"
                }`}
              >
                Monthly
              </button>
              <button
                type="button"
                aria-pressed={yearly}
                onClick={() => setYearly(true)}
                className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 ${
                  yearly ? "bg-[var(--surface-muted)] text-[var(--foreground)]" : "text-[var(--muted)]"
                }`}
              >
                Yearly
                <span className="rounded-full bg-emerald-600/10 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:text-emerald-200">
                  2 months free
                </span>
              </button>
            </div>
          </div>
        </header>

        <section id="plans" aria-label="Plans">
          <div className="grid items-stretch gap-4 lg:grid-cols-3">
            {plans.map((plan) => {
              const isPopular = plan.id === "pro";
              const price = yearly ? plan.yearlyPrice : plan.monthlyPrice;
              return (
                <article
                  key={plan.id}
                  id={plan.id}
                  className={`app-card relative flex min-w-0 flex-col p-5 sm:p-6 ${
                    isPopular ? "border-2 border-emerald-600 shadow-lg shadow-emerald-900/10" : ""
                  }`}
                >
                  {isPopular && (
                    <span className="absolute -top-3 left-5 inline-flex items-center gap-1 rounded-full bg-emerald-700 px-3 py-1 text-xs font-bold text-white">
                      <Star className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                      Most popular
                    </span>
                  )}
                  <div className={isPopular ? "pt-2" : ""}>
                    <h2 className="text-xl font-bold">{plan.name}</h2>
                    <p className="mt-1 min-h-10 text-sm text-[var(--muted)]">{plan.description}</p>
                    <div className="mt-5 flex items-baseline gap-1">
                      <span className="text-4xl font-bold tracking-tight">${price}</span>
                      <span className="text-sm text-[var(--muted)]">
                        /{plan.id === "free" ? "forever" : yearly ? "year" : "month"}
                      </span>
                    </div>
                    <p className="mt-1 h-5 text-xs text-[var(--muted)]">
                      {yearly && plan.id !== "free" ? "Billed yearly (example price)" : " "}
                    </p>
                  </div>

                  <ul className="mt-5 flex-1 space-y-3 border-t border-[var(--border)] pt-5">
                    {plan.features.map((feature) => (
                      <li key={feature.label} className="flex items-start gap-2.5 text-sm leading-5">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-300" aria-hidden="true" />
                        <span className="min-w-0">
                          {feature.label}
                          {feature.comingSoon && <ComingSoonPill />}
                        </span>
                      </li>
                    ))}
                  </ul>

                  {plan.id === "free" ? (
                    <button
                      type="button"
                      disabled
                      className="mt-6 w-full rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] px-4 py-2.5 text-sm font-semibold text-[var(--muted)] disabled:cursor-not-allowed"
                    >
                      Current plan
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setDialogOpen(true)}
                      className={`mt-6 w-full rounded-lg px-4 py-2.5 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 ${
                        isPopular
                          ? "bg-emerald-700 text-white hover:bg-emerald-800"
                          : "border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)]"
                      }`}
                    >
                      Choose {plan.name}
                    </button>
                  )}
                </article>
              );
            })}
          </div>
        </section>

        <section aria-labelledby="plan-comparison">
          <div className="mb-4">
            <h2 id="plan-comparison" className="text-2xl font-bold">Compare plans</h2>
            <p className="mt-1 text-sm text-[var(--muted)]">Example features and limits for this demo.</p>
          </div>
          <div
            className="contain-paint overflow-x-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)]"
            tabIndex={0}
            aria-label="Plan comparison table. Scroll horizontally to compare plans."
          >
            <table className="w-full min-w-[680px] border-collapse text-left text-sm">
              <caption className="sr-only">Feature comparison for Free, Pro, and Team plans.</caption>
              <thead className="bg-[var(--surface-muted)]">
                <tr>
                  <th scope="col" className="w-[36%] px-4 py-3 font-semibold">Feature</th>
                  {plans.map((plan) => (
                    <th key={plan.id} scope="col" className={`px-4 py-3 font-bold ${plan.id === "pro" ? "text-emerald-700 dark:text-emerald-300" : ""}`}>
                      {plan.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {comparisonRows.map((row) => (
                  <tr key={row.feature}>
                    <th scope="row" className="px-4 py-3 font-medium">{row.feature}</th>
                    {row.values.map((value, index) => (
                      <td key={`${row.feature}-${plans[index].id}`} className="px-4 py-3 text-[var(--muted)]">
                        {typeof value === "string" ? value : value ? (
                          <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-300">
                            <Check className="h-4 w-4" aria-hidden="true" />
                            <span className="sr-only">Included</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5">
                            <Minus className="h-4 w-4" aria-hidden="true" />
                            <span className="sr-only">Not included</span>
                          </span>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section aria-labelledby="plan-limits">
          <div className="mb-4">
            <h2 id="plan-limits" className="text-2xl font-bold">What happens at the limit</h2>
            <p className="mt-1 text-sm text-[var(--muted)]">Static examples only. Limits are not enforced.</p>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <article className="app-card p-5">
              <div className="flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-emerald-700 dark:text-emerald-300" aria-hidden="true" />
                <h3 className="font-bold">AI limit</h3>
              </div>
              <p className="mt-3 text-sm leading-6 text-[var(--muted)]">
                You have reached the 10-suggestions-per-hour limit. Try again later.
              </p>
              <Link href="#team" className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-700 hover:underline dark:text-emerald-300">
                See Team plan <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </article>
            <article className="app-card p-5">
              <div className="flex items-center gap-2">
                <Users className="h-5 w-5 text-emerald-700 dark:text-emerald-300" aria-hidden="true" />
                <h3 className="font-bold">Account limit</h3>
              </div>
              <p className="mt-3 text-sm leading-6 text-[var(--muted)]">
                Free plans can connect 1 account per platform. Upgrade to Pro to connect up to 4.
              </p>
              <Link href="#pro" className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-700 hover:underline dark:text-emerald-300">
                See Pro plan <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </article>
          </div>
        </section>

        <section aria-labelledby="plans-faq" className="mx-auto max-w-4xl">
          <div className="mb-4">
            <h2 id="plans-faq" className="text-2xl font-bold">Frequently asked questions</h2>
          </div>
          <div className="space-y-2">
            {frequentlyAskedQuestions.map(({ question, answer }) => (
              <details key={question} className="app-card group p-4">
                <summary className="cursor-pointer list-none pr-6 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600">
                  {question}
                </summary>
                <p className="mt-3 text-sm leading-6 text-[var(--muted)]">{answer}</p>
              </details>
            ))}
          </div>
        </section>
      </div>
      <DemoPaymentDialog open={dialogOpen} onClose={() => setDialogOpen(false)} />
    </main>
  );
}
