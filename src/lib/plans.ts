export type PlanFeature = {
  label: string;
  comingSoon?: boolean;
};

export type PlanId = "free" | "pro" | "team";

export type Plan = {
  id: PlanId;
  name: string;
  monthlyPrice: number;
  yearlyPrice: number;
  description: string;
  features: PlanFeature[];
};

export const plans: Plan[] = [
  {
    id: "free",
    name: "Free",
    monthlyPrice: 0,
    yearlyPrice: 0,
    description: "A simple way to bring your replies together.",
    features: [
      { label: "1 account per platform" },
      { label: "Unified inbox" },
      { label: "Filters and saved replies" },
      { label: "A few AI reply tries" },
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
      { label: "AI reply drafts: up to 10 per hour" },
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
      { label: "Higher AI limit" },
      { label: "Shared inbox", comingSoon: true },
      { label: "Reports", comingSoon: true },
    ],
  },
];

export const planComparisonRows: { feature: string; values: (string | boolean)[] }[] = [
  { feature: "Accounts per platform", values: ["1", "Up to 4", "5 or more"] },
  { feature: "AI reply drafts", values: ["Limited", "10 per hour", "Higher limit"] },
  { feature: "Custom AI style", values: [false, true, true] },
  { feature: "Priority levels", values: [false, true, true] },
  { feature: "Shared inbox", values: [false, false, true] },
  { feature: "Analytics", values: [false, false, true] },
];
