import { Check, Star } from "lucide-react";
import type { Plan } from "@/lib/plans";
import ComingSoonPill from "@/components/plan-coming-soon-pill";

export default function PlanCard({
  plan,
  yearly = false,
  compact = false,
  highlighted = false,
  action,
}: {
  plan: Plan;
  yearly?: boolean;
  compact?: boolean;
  highlighted?: boolean;
  action?: React.ReactNode;
}) {
  const price = yearly ? plan.yearlyPrice : plan.monthlyPrice;

  return (
    <article
      id={plan.id}
      className={`app-card relative flex min-w-0 flex-col ${
        compact ? "p-4 sm:p-5" : "p-5 sm:p-6"
      } ${
        highlighted ? "border-2 border-emerald-600 shadow-lg shadow-emerald-900/10" : ""
      }`}
    >
      {highlighted && (
        <span className="absolute -top-3 left-4 inline-flex items-center gap-1 rounded-full bg-emerald-700 px-3 py-1 text-xs font-bold text-white sm:left-5">
          <Star className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
          Most popular
        </span>
      )}
      <div className={highlighted ? "pt-2" : ""}>
        <h3 className="text-xl font-bold">{plan.name}</h3>
        <p className="mt-1 min-h-10 text-sm text-[var(--muted)]">{plan.description}</p>
        <div className="mt-3 flex items-baseline gap-1">
          <span className="text-3xl font-bold tracking-tight">${price}</span>
          <span className="text-sm text-[var(--muted)]">
            /{plan.id === "free" ? "forever" : yearly ? "year" : "month"}
          </span>
        </div>
        {yearly && plan.id !== "free" && (
          <p className="mt-1 text-xs text-[var(--muted)]">Billed yearly (example price)</p>
        )}
      </div>

      <ul className={`flex-1 border-t border-[var(--border)] ${
        compact ? "mt-4 space-y-2.5 pt-4" : "mt-5 space-y-3 pt-5"
      }`}>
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

      {action}
    </article>
  );
}
