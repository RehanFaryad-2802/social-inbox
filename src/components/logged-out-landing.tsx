"use client";

import {
  ArrowDown,
  ArrowRight,
  Bookmark,
  Building2,
  CalendarDays,
  Check,
  CheckCheck,
  ChevronDown,
  FileText,
  GraduationCap,
  Inbox,
  LayoutGrid,
  LockKeyhole,
  Mail,
  MailOpen,
  MessageCircle,
  MessageSquareText,
  Moon,
  Send,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Star,
  Trash2,
  Users,
  Video,
} from "lucide-react";
import type { KeyboardEvent, ReactNode } from "react";
import { useRef, useState } from "react";
import Link from "next/link";
import AuthButtons from "@/components/auth-buttons";
import PlanCard from "@/components/plan-card";
import ComingSoonPill from "@/components/plan-coming-soon-pill";
import { plans } from "@/lib/plans";

const ACCESS_REQUEST_EMAIL = "owner@example.com";
type PlatformBrand = "youtube" | "facebook" | "instagram" | "tiktok" | "gmail";
type PreviewTab = "inbox" | "posts" | "mail";
const platformBrands: Array<{ name: string; brand: PlatformBrand }> = [
  { name: "YouTube", brand: "youtube" },
  { name: "Facebook", brand: "facebook" },
  { name: "Instagram", brand: "instagram" },
  { name: "TikTok", brand: "tiktok" },
  { name: "Gmail", brand: "gmail" },
];

const features = [
  { icon: Inbox, title: "Unified inbox", detail: "DMs, comments and mail in one list" },
  { icon: Video, title: "Posts page", detail: "Videos and posts from every platform with comment counts" },
  { icon: MailOpen, title: "Gmail-style mail reader", detail: "Read and reply to Gmail threads in a focused reader" },
  { icon: SlidersHorizontal, title: "Smart filters", detail: "Platform, type, status, date and saved default filters" },
  { icon: MessageSquareText, title: "Saved replies", detail: "Keep reusable replies close for faster answers" },
  { icon: CheckCheck, title: "Stay organized", detail: "Mark conversations read, unread, starred or done" },
  { icon: ShieldAlert, title: "Reply guard", detail: "See when Messenger or Instagram replies are blocked after 24 hours" },
  { icon: Moon, title: "Light and dark theme", detail: "Choose the comfortable look for your workspace" },
];

const platforms: Array<{
  brand: PlatformBrand;
  name: string;
  detail: string;
}> = [
  { brand: "youtube", name: "YouTube", detail: "Posts, comments and replies" },
  { brand: "facebook", name: "Facebook Page", detail: "Comments and Messenger DMs" },
  {
    brand: "instagram",
    name: "Instagram",
    detail: "Comments and DMs. Requires a Professional account linked to a Page.",
  },
  { brand: "tiktok", name: "TikTok", detail: "Your videos. Comments are not available." },
  { brand: "gmail", name: "Gmail", detail: "Mail threads and replies" },
];

const conversations = [
  { name: "Demo Creator", detail: "Thanks for watching the demo", platform: "YouTube", color: "youtube" },
  { name: "Sample Viewer", detail: "A sample direct message", platform: "Instagram", color: "instagram" },
  { name: "Example Fan", detail: "A fictional comment preview", platform: "Facebook", color: "facebook" },
  { name: "Demo Sender", detail: "A sample email thread", platform: "Gmail", color: "gmail" },
];

const faqItems: Array<{ question: string; answer: ReactNode }> = [
  { question: "Is it free?", answer: "Yes during testing." },
  {
    question: "Why do I see “testing mode”?",
    answer: "Platforms like Meta and TikTok require app review before public use. Invited testers only for now.",
  },
  {
    question: "What do I need for Instagram?",
    answer: "A Professional account linked to a Facebook Page where you are admin.",
  },
  {
    question: "Can it read my private chats?",
    answer: "Only messages sent to the accounts you connect.",
  },
  {
    question: "Can I post from it?",
    answer: "Not yet. It is on the roadmap.",
  },
  {
    question: "How do I delete my data?",
    answer: <>Visit the <Link href="/data-deletion">Data Deletion page</Link>.</>,
  },
];

function BrandMark({ brand }: { brand: PlatformBrand }) {
  if (brand === "youtube") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path fill="#ff0033" d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.6 12 3.6 12 3.6s-7.5 0-9.4.5A3 3 0 0 0 .5 6.2C0 8.1 0 12 0 12s0 3.9.5 5.8a3 3 0 0 0 2.1 2.1c1.9.5 9.4.5 9.4.5s7.5 0 9.4-.5a3 3 0 0 0 2.1-2.1c.5-1.9.5-5.8.5-5.8s0-3.9-.5-5.8Z" />
        <path fill="#fff" d="m9.6 15.6 6.2-3.6-6.2-3.6v7.2Z" />
      </svg>
    );
  }
  if (brand === "facebook") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path fill="#0866ff" d="M24 12a12 12 0 1 0-13.9 11.9v-8.4H7.1V12h3V9.3c0-3 1.8-4.7 4.5-4.7 1.3 0 2.6.2 2.6.2v2.9h-1.5c-1.5 0-2 .9-2 1.9V12h3.4l-.5 3.5h-2.9v8.4A12 12 0 0 0 24 12Z" />
      </svg>
    );
  }
  if (brand === "instagram") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="2.5" y="2.5" width="19" height="19" rx="5.5" fill="none" stroke="#d62976" strokeWidth="2.5" />
        <circle cx="12" cy="12" r="4.3" fill="none" stroke="#d62976" strokeWidth="2.2" />
        <circle cx="18" cy="6.5" r="1.3" fill="#d62976" />
      </svg>
    );
  }
  if (brand === "tiktok") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="12" fill="#fff" />
        <path fill="#111827" d="M14.1 3.2h3.2c.2 2.2 1.3 3.7 3.5 4v3.2a9.3 9.3 0 0 1-3.5-1v6.2a6.4 6.4 0 1 1-6.4-6.4c.4 0 .8 0 1.2.1v3.4a3.1 3.1 0 1 0 1.9 2.9V3.2Z" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285f4" d="M2 7.2v12.1c0 1 .8 1.7 1.7 1.7h3V9.8L2 7.2Z" />
      <path fill="#34a853" d="M17.3 9.8V21h3c.9 0 1.7-.7 1.7-1.7V7.2l-4.7 2.6Z" />
      <path fill="#fbbc04" d="M20.3 4.1c1 .1 1.7 1 1.7 2v2.1l-4.7 3.4V6.8l3-2.7Z" />
      <path fill="#ea4335" d="M2 5.3c0-1.4 1.6-2.2 2.7-1.4L12 9.3l7.3-5.4C20.4 3.1 22 3.9 22 5.3v1.9L12 14.5 2 7.2V5.3Z" />
      <path fill="#4285f4" d="M2 7.2v12.1c0 1 .8 1.7 1.7 1.7h3V9.8L2 7.2Z" />
    </svg>
  );
}

function PlatformMarks() {
  return (
    <div className="landing-platforms" role="img" aria-label="YouTube, Facebook, Instagram, TikTok and Gmail">
      {platformBrands.map(({ brand }) => {
        return (
          <span className={`landing-platform-icon ${brand}`} key={brand} aria-hidden="true">
            <BrandMark brand={brand} />
          </span>
        );
      })}
      <span className="landing-more-pill">+ more coming</span>
    </div>
  );
}

function BrowserFrame({ address, children }: { address: string; children: ReactNode }) {
  return (
    <div className="landing-preview-frame">
      <div className="landing-browser-bar">
        <span aria-hidden="true" />
        <span aria-hidden="true" />
        <span aria-hidden="true" />
        <div className="landing-browser-address">{address}</div>
        <strong className="landing-demo-tag">FICTIONAL DEMO</strong>
      </div>
      {children}
    </div>
  );
}

function InboxPreview() {
  return (
    <BrowserFrame address="Social Inbox · Inbox preview">
      <div className="landing-preview-app">
        <aside className="landing-preview-list">
          <div className="landing-preview-title">Inbox</div>
          {conversations.map((conversation, index) => (
            <div className={`landing-preview-row${index === 0 ? " is-selected" : ""}`} key={conversation.name}>
              <span className="landing-preview-avatar">{conversation.name.split(" ").map((part) => part[0]).join("")}</span>
              <span className="landing-preview-person">
                <strong>{conversation.name}</strong>
                <span>{conversation.detail}</span>
              </span>
              <span className={`landing-platform-badge ${conversation.color}`}>{conversation.platform}</span>
            </div>
          ))}
        </aside>
        <section className="landing-preview-chat" aria-label="Fictional demo conversation">
          <div className="landing-chat-heading">
            <span className="landing-preview-avatar">DC</span>
            <span><strong>Demo Creator</strong><small>Sample YouTube comment</small></span>
            <span className="landing-chat-actions"><Star /><Bookmark /></span>
          </div>
          <div className="landing-chat-body">
            <span className="landing-date-divider">SAMPLE CONVERSATION</span>
            <div className="landing-message incoming">This is an example comment, not a real message.</div>
            <div className="landing-message outgoing">Thanks for checking out this fictional demo!</div>
          </div>
          <div className="landing-chat-reply">
            <span>Demo reply composer</span>
            <span className="landing-reply-send"><ArrowDown /></span>
          </div>
        </section>
      </div>
    </BrowserFrame>
  );
}

function PostsPreview() {
  return (
    <BrowserFrame address="Social Inbox · Posts preview">
      <div className="landing-posts-mock">
        <div className="landing-mock-sidebar"><Inbox /><LayoutGrid /><Mail /></div>
        <div className="landing-mock-content">
          <div className="landing-mock-heading"><strong>Posts</strong><span>Filters: All platforms</span></div>
          <div className="landing-post-card">
            <span className="landing-post-image"><Video /></span>
            <span><strong>Sample video post</strong><small>Demo Creator · YouTube</small></span>
            <span className="landing-post-comments"><MessageCircle /> Comments</span>
          </div>
          <div className="landing-post-card">
            <span className="landing-post-image second"><FileText /></span>
            <span><strong>Example photo post</strong><small>Demo Creator · Facebook</small></span>
            <span className="landing-post-comments"><MessageCircle /> Comments</span>
          </div>
        </div>
      </div>
    </BrowserFrame>
  );
}

function MailPreview() {
  return (
    <BrowserFrame address="Social Inbox · Mail preview">
      <div className="landing-mail-mock">
        <aside className="landing-mail-list">
          <strong>Sample mail</strong>
          <span className="is-current"><b>Demo Sender</b><small>Example project update</small></span>
          <span><b>Sample Contact</b><small>Fictional event details</small></span>
        </aside>
        <article className="landing-mail-message">
          <span className="landing-mail-kicker">FICTIONAL EMAIL</span>
          <h3>Example project update</h3>
          <p>From <strong>Demo Sender</strong> &lt;demo@example.test&gt;</p>
          <div>This sample email illustrates how a connected Gmail thread could appear in the reader.</div>
          <button type="button" disabled><ReplyIcon /> Reply in demo</button>
        </article>
      </div>
    </BrowserFrame>
  );
}

function ReplyIcon() {
  return <Send aria-hidden="true" />;
}

function PreviewPanel({ tab }: { tab: PreviewTab }) {
  if (tab === "posts") return <PostsPreview />;
  if (tab === "mail") return <MailPreview />;
  return <InboxPreview />;
}

export default function LoggedOutLanding({ authError }: { authError: string | null }) {
  const [activePreview, setActivePreview] = useState<PreviewTab>("inbox");
  const [openQuestion, setOpenQuestion] = useState<number | null>(null);
  const previewTabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handlePreviewKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % 3;
    if (event.key === "ArrowLeft") nextIndex = (currentIndex + 2) % 3;
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = 2;
    if (nextIndex === null) return;
    event.preventDefault();
    const nextTab = (["inbox", "posts", "mail"] as const)[nextIndex];
    setActivePreview(nextTab);
    previewTabRefs.current[nextIndex]?.focus();
  };

  return (
    <main className="landing-page" id="top">
      <section className="landing-hero landing-container">
        <div className="landing-hero-copy">
          <p className="landing-eyebrow"><span /> ALL YOUR SOCIAL, ONE INBOX</p>
          <h1>All your comments, DMs and posts in one place.</h1>
          <p className="landing-intro">
            Connect YouTube, Facebook, Instagram, TikTok and Gmail. Read, filter and reply from one clean inbox.
          </p>
          <PlatformMarks />
          <ul className="landing-features">
            <li><MessageCircle aria-hidden="true" /><span>One inbox for DMs, comments and mail</span></li>
            <li><CheckCheck aria-hidden="true" /><span>Unread, star, done and saved replies</span></li>
            <li><ShieldCheck aria-hidden="true" /><span>Your data stays private: tokens are encrypted and you can disconnect anytime</span></li>
          </ul>
        </div>

        <section className="landing-signin-card" id="sign-in" aria-labelledby="landing-signin-title">
          <div className="landing-signin-mark" aria-hidden="true"><Mail /></div>
          <h2 id="landing-signin-title">Sign in to Social Inbox</h2>
          <p className="landing-signin-copy">
            Use your Google or Facebook account. You will connect your social accounts after signing in.
          </p>
          <AuthButtons authError={authError} landing />
          <p className="landing-legal-copy">
            By continuing you agree to the <Link href="/terms">Terms of Service</Link> and <Link href="/privacy">Privacy Policy</Link>
          </p>
          <div className="landing-testing-note">
            <div>
              <strong>Testing mode</strong>
              <p>Only invited testers can sign in right now. Ask the owner to add your email.</p>
            </div>
            <a href={`mailto:${ACCESS_REQUEST_EMAIL}?subject=${encodeURIComponent("Social Inbox access request")}`}>
              Request access
            </a>
          </div>
        </section>
      </section>

      <section className="landing-facts landing-container" aria-label="At a glance">
        <div><strong>5+</strong><span>platforms</span></div>
        <div><strong>One</strong><span>inbox</span></div>
        <div><strong>24h</strong><span>reply guard</span></div>
        <div><strong>Anytime</strong><span>disconnect anytime</span></div>
      </section>

      <section className="landing-content-section" id="features" aria-labelledby="landing-features-title">
        <div className="landing-container">
          <div className="landing-block-heading">
            <p className="landing-eyebrow"><span /> BUILT FOR THE EVERYDAY</p>
            <h2 id="landing-features-title">Everything you need to stay on top of replies</h2>
          </div>
          <div className="landing-feature-grid">
            {features.map(({ icon: Icon, title, detail }) => (
              <article className="landing-feature-card" key={title}>
                <span className="landing-section-icon"><Icon aria-hidden="true" /></span>
                <h3>{title}</h3>
                <p>{detail}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="landing-content-section landing-platform-section" id="platforms" aria-labelledby="landing-platforms-title">
        <div className="landing-container">
          <div className="landing-block-heading">
            <p className="landing-eyebrow"><span /> YOUR CONNECTED ACCOUNTS</p>
            <h2 id="landing-platforms-title">Connect the accounts you use</h2>
          </div>
          <div className="landing-platform-grid">
            {platforms.map(({ brand, name, detail }) => (
              <article className="landing-platform-card" key={brand}>
                <span className={`landing-platform-card-icon ${brand}`} aria-hidden="true"><BrandMark brand={brand} /></span>
                <div><h3>{name}</h3><p>{detail}</p></div>
              </article>
            ))}
          </div>
          <div className="landing-coming-soon">
            <strong>Coming soon</strong>
            <div>
              {["Threads", "Telegram", "Discord", "WhatsApp Business"].map((name) => (
                <span className="landing-coming-pill" key={name}>{name}</span>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="landing-content-section" id="plans" aria-labelledby="landing-plans-title">
        <div className="landing-container">
          <div className="landing-block-heading">
            <p className="landing-eyebrow"><span /> PLANS</p>
            <h2 id="landing-plans-title">Free to start. Pro when you grow.</h2>
            <p>Use one account per platform for free. Upgrade for more accounts and AI help.</p>
          </div>
          <p className="status-banner status-banner-warning mx-auto mb-5 max-w-3xl rounded-xl px-4 py-3 text-center text-sm">
            Demo plans. No real payment is taken yet.
          </p>
          <div className="grid items-stretch gap-4 lg:grid-cols-3">
            {plans.map((plan) => (
              <PlanCard
                key={plan.id}
                plan={plan}
                compact
                highlighted={plan.id === "pro"}
              />
            ))}
          </div>
          <div className="mt-6 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5">
            <h3 className="text-sm font-bold">Pro highlights</h3>
            <ul className="mt-3 grid gap-3 sm:grid-cols-3">
              <li className="flex items-start gap-2 text-sm text-[var(--foreground)]">
                <Users className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-300" aria-hidden="true" />
                <span>More accounts per platform <ComingSoonPill /></span>
              </li>
              <li className="flex items-start gap-2 text-sm text-[var(--foreground)]">
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-300" aria-hidden="true" />
                <span>AI reply drafts in your style</span>
              </li>
              <li className="flex items-start gap-2 text-sm text-[var(--foreground)]">
                <Star className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-300" aria-hidden="true" />
                <span>Priority for important contacts <ComingSoonPill /></span>
              </li>
            </ul>
          </div>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <a
              href="#sign-in"
              className="inline-flex min-h-11 items-center justify-center rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-emerald-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 motion-reduce:transition-none"
            >
              Start free
            </a>
            <Link
              href="/pricing"
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] px-5 py-2.5 text-sm font-bold text-[var(--foreground)] transition-colors hover:bg-[var(--surface-muted)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 motion-reduce:transition-none"
            >
              Compare all plans
            </Link>
          </div>
        </div>
      </section>

      <section className="landing-content-section landing-product-section" aria-labelledby="landing-preview-title">
        <div className="landing-container">
          <div className="landing-block-heading">
            <p className="landing-eyebrow"><span /> TAKE A LOOK AROUND</p>
            <h2 id="landing-preview-title">A calmer place for every conversation</h2>
            <p>These are fictional previews, not live account data.</p>
          </div>
          <div className="landing-preview-tabs" role="tablist" aria-label="Product previews">
            {(["inbox", "posts", "mail"] as const).map((tab, index) => (
              <button
                key={tab}
                ref={(element) => { previewTabRefs.current[index] = element; }}
                id={`preview-tab-${tab}`}
                type="button"
                role="tab"
                aria-selected={activePreview === tab}
                aria-controls="preview-panel"
                tabIndex={activePreview === tab ? 0 : -1}
                onClick={() => setActivePreview(tab)}
                onKeyDown={(event) => handlePreviewKeyDown(event, index)}
              >
                {tab === "inbox" ? <Inbox /> : tab === "posts" ? <LayoutGrid /> : <Mail />}
                <span>{tab === "inbox" ? "Inbox" : tab === "posts" ? "Posts" : "Mail"}</span>
              </button>
            ))}
          </div>
          <div
            className="landing-preview-tabpanel"
            id="preview-panel"
            role="tabpanel"
            aria-labelledby={`preview-tab-${activePreview}`}
            tabIndex={0}
          >
            <PreviewPanel tab={activePreview} />
          </div>
        </div>
      </section>

      <section className="landing-content-section" aria-labelledby="landing-audience-title">
        <div className="landing-container">
          <div className="landing-block-heading">
            <p className="landing-eyebrow"><span /> MADE TO FIT YOUR DAY</p>
            <h2 id="landing-audience-title">Who it is for</h2>
          </div>
          <div className="landing-audience-grid">
            <article><span className="landing-section-icon"><Video /></span><h3>Creators</h3><p>Keep up with comments and messages around your content.</p></article>
            <article><span className="landing-section-icon"><Building2 /></span><h3>Small businesses</h3><p>Bring customer conversations together in one place.</p></article>
            <article><span className="landing-section-icon"><GraduationCap /></span><h3>Students and teams</h3><p>Organize shared conversations and replies with less switching.</p></article>
          </div>
        </div>
      </section>

      <section className="landing-content-section landing-security-section" aria-labelledby="landing-security-title">
        <div className="landing-container">
          <div className="landing-block-heading">
            <p className="landing-eyebrow"><span /> PRIVACY IS BUILT IN</p>
            <h2 id="landing-security-title">Your accounts stay yours</h2>
          </div>
          <ul className="landing-security-grid">
            <li><LockKeyhole /><span>Sign in with Google or Facebook. We never see or store your passwords</span></li>
            <li><ShieldCheck /><span>Access tokens are encrypted</span></li>
            <li><Check /><span>You choose which accounts to connect</span></li>
            <li><Trash2 /><span>Disconnect or <Link href="/data-deletion">delete your data anytime</Link></span></li>
          </ul>
        </div>
      </section>

      <section className="landing-content-section" id="how-it-works" aria-labelledby="landing-how-title">
        <div className="landing-container">
          <div className="landing-block-heading">
            <p className="landing-eyebrow"><span /> SIMPLE BY DESIGN</p>
            <h2 id="landing-how-title">How it works</h2>
          </div>
          <ol className="landing-steps">
            <li><span>01</span><div><h3>Sign in</h3><p>Use your Google or Facebook account to get started.</p></div><Check /></li>
            <li><span>02</span><div><h3>Connect your accounts</h3><p>Choose the platforms you want to bring together.</p></div><Check /></li>
            <li><span>03</span><div><h3>Read and reply in one place</h3><p>Keep every conversation moving from one clean inbox.</p></div><Check /></li>
          </ol>
        </div>
      </section>

      <section className="landing-content-section landing-faq-section" id="faq" aria-labelledby="landing-faq-title">
        <div className="landing-container landing-faq-container">
          <div className="landing-block-heading">
            <p className="landing-eyebrow"><span /> GOOD TO KNOW</p>
            <h2 id="landing-faq-title">Frequently asked questions</h2>
          </div>
          <div className="landing-faq-list">
            {faqItems.map(({ question, answer }, index) => {
              const isOpen = openQuestion === index;
              return (
                <div className="landing-faq-item" key={question}>
                  <h3>
                    <button
                      type="button"
                      id={`faq-question-${index}`}
                      aria-expanded={isOpen}
                      aria-controls={`faq-answer-${index}`}
                      onClick={() => setOpenQuestion(isOpen ? null : index)}
                    >
                      <span>{question}</span><ChevronDown aria-hidden="true" />
                    </button>
                  </h3>
                  <div
                    className="landing-faq-answer"
                    id={`faq-answer-${index}`}
                    role="region"
                    aria-labelledby={`faq-question-${index}`}
                    hidden={!isOpen}
                  >
                    <p>{answer}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section className="landing-roadmap-strip" aria-label="Roadmap">
        <div className="landing-container landing-roadmap-inner">
          <div><p className="landing-eyebrow"><span /> ON THE ROADMAP</p><h2>More ways to stay connected</h2></div>
          <div className="landing-roadmap-items">
            {["Threads", "Telegram and Discord", "WhatsApp Business", "Post upload", "Mobile app"].map((item) => (
              <span key={item}><CalendarDays aria-hidden="true" />{item}</span>
            ))}
          </div>
        </div>
      </section>

      <section className="landing-final-cta landing-container" aria-labelledby="landing-cta-title">
        <div>
          <p className="landing-eyebrow"><span /> START WITH ONE INBOX</p>
          <h2 id="landing-cta-title">Ready to clean up your inbox?</h2>
          <p>Sign in, then choose which accounts you want to connect.</p>
        </div>
        <div className="landing-cta-actions">
          <AuthButtons authError={authError} landing />
          <a className="landing-back-top" href="#top">Back to top <ArrowRight aria-hidden="true" /></a>
        </div>
      </section>

      <footer className="landing-footer landing-container">
        <Link className="landing-footer-brand" href="/">Social Inbox</Link>
        <nav aria-label="Footer links">
          <Link href="/privacy">Privacy Policy</Link>
          <Link href="/terms">Terms of Service</Link>
          <Link href="/data-deletion">Data Deletion</Link>
          <Link href="/pricing">Plans</Link>
          <Link href="/notices">Notices &amp; Info</Link>
        </nav>
        <span>© 2026 Social Inbox</span>
      </footer>

    </main>
  );
}
