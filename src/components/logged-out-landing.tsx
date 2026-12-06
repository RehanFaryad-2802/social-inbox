"use client";

import {
  ArrowDown,
  Bookmark,
  Check,
  CheckCheck,
  Mail,
  MessageCircle,
  ShieldCheck,
  Star,
} from "lucide-react";
import Link from "next/link";
import AuthButtons from "@/components/auth-buttons";

const ACCESS_REQUEST_EMAIL = "owner@example.com";

const features = [
  { icon: MessageCircle, text: "One inbox for DMs, comments and mail" },
  { icon: CheckCheck, text: "Unread, star, done and saved replies" },
  { icon: ShieldCheck, text: "Your data stays private: tokens are encrypted and you can disconnect anytime" },
];

const conversations = [
  { name: "Maya Chen", detail: "Loved the new video!", platform: "YouTube", color: "youtube", time: "2m" },
  { name: "Jordan Lee", detail: "Hey, is this still available?", platform: "Instagram", color: "instagram", time: "18m" },
  { name: "Alex Morgan", detail: "Thanks for sharing this 💚", platform: "Facebook", color: "facebook", time: "1h" },
  { name: "Sam Rivera", detail: "Your weekly update is here", platform: "Gmail", color: "gmail", time: "3h" },
];

function BrandMark({ brand }: { brand: "youtube" | "facebook" | "instagram" | "tiktok" | "gmail" }) {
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
        <defs>
          <linearGradient id="instagram-gradient" x1="0" x2="1" y1="1" y2="0">
            <stop offset="0" stopColor="#ffb02e" />
            <stop offset=".5" stopColor="#e1306c" />
            <stop offset="1" stopColor="#833ab4" />
          </linearGradient>
        </defs>
        <rect x="2.5" y="2.5" width="19" height="19" rx="5.5" fill="none" stroke="url(#instagram-gradient)" strokeWidth="2.5" />
        <circle cx="12" cy="12" r="4.3" fill="none" stroke="url(#instagram-gradient)" strokeWidth="2.2" />
        <circle cx="18" cy="6.5" r="1.3" fill="#e1306c" />
      </svg>
    );
  }
  if (brand === "tiktok") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path fill="#25f4ee" d="M16.6 2c.3 2.7 1.8 4.3 4.4 4.5v4.1a10 10 0 0 1-4.4-1.4v7.4a7.3 7.3 0 1 1-7.3-7.3c.4 0 .8 0 1.2.1v4.2a3.3 3.3 0 1 0 2.1 3.1V2h4Z" transform="translate(-1)" />
        <path fill="#fe2c55" d="M15.4 2c.3 2.7 1.8 4.3 4.4 4.5v4.1a10 10 0 0 1-4.4-1.4v7.4a7.3 7.3 0 1 1-7.3-7.3c.4 0 .8 0 1.2.1v4.2a3.3 3.3 0 1 0 2.1 3.1V2h4Z" transform="translate(-1)" />
        <path fill="#111827" d="M16 2c.3 2.7 1.8 4.3 4.4 4.5v4.1A10 10 0 0 1 16 9.2v7.4a7.3 7.3 0 1 1-7.3-7.3c.4 0 .8 0 1.2.1v4.2a3.3 3.3 0 1 0 2.1 3.1V2h4Z" transform="translate(-1)" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285f4" d="M2 5.5 12 13l10-7.5V19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5.5Z" />
      <path fill="#34a853" d="M2 5.5V19a2 2 0 0 0 2 2h2V9L2 5.5Z" />
      <path fill="#fbbc04" d="M18 9v12h2a2 2 0 0 0 2-2V5.5L18 9Z" />
      <path fill="#ea4335" d="M2 5.5 4 4h16l2 1.5L12 13 2 5.5Z" />
    </svg>
  );
}

function PlatformMarks() {
  return (
    <div className="landing-platforms" aria-label="YouTube, Facebook, Instagram, TikTok and Gmail">
      {(["youtube", "facebook", "instagram", "tiktok", "gmail"] as const).map((brand) => (
        <span className="landing-platform-icon" key={brand} aria-hidden="true">
          <BrandMark brand={brand} />
        </span>
      ))}
      <span className="landing-more-pill">+ more coming</span>
    </div>
  );
}

function InboxPreview() {
  return (
    <div className="landing-preview-frame" aria-label="Example Social Inbox preview">
      <div className="landing-browser-bar" aria-hidden="true">
        <span />
        <span />
        <span />
        <div className="landing-browser-address">app.socialinbox.example/inbox</div>
      </div>
      <div className="landing-preview-app">
        <aside className="landing-preview-list">
          <div className="landing-preview-title">Inbox <span>4</span></div>
          {conversations.map((conversation, index) => (
            <div className={`landing-preview-row${index === 0 ? " is-selected" : ""}`} key={conversation.name}>
              <span className="landing-preview-avatar">{conversation.name.split(" ").map((part) => part[0]).join("")}</span>
              <span className="landing-preview-person">
                <strong>{conversation.name}</strong>
                <span>{conversation.detail}</span>
              </span>
              <span className={`landing-platform-badge ${conversation.color}`}>{conversation.platform}</span>
              <span className="landing-preview-time">{conversation.time}</span>
            </div>
          ))}
        </aside>
        <section className="landing-preview-chat" aria-label="Sample conversation">
          <div className="landing-chat-heading">
            <span className="landing-preview-avatar">MC</span>
            <span><strong>Maya Chen</strong><small>YouTube comment</small></span>
            <span className="landing-chat-actions"><Star /><Bookmark /></span>
          </div>
          <div className="landing-chat-body">
            <span className="landing-date-divider">TODAY</span>
            <div className="landing-message incoming">Loved the new video! The tips were so helpful.</div>
            <div className="landing-message outgoing">So glad you enjoyed it, Maya. Thanks for watching!</div>
          </div>
          <div className="landing-chat-reply">
            <span>Write a reply...</span>
            <span className="landing-reply-send"><ArrowDown /></span>
          </div>
        </section>
      </div>
    </div>
  );
}

export default function LoggedOutLanding({ authError }: { authError: string | null }) {
  return (
    <main className="landing-page">
      <section className="landing-hero landing-container">
        <div className="landing-hero-copy">
          <p className="landing-eyebrow"><span /> ALL YOUR SOCIAL, ONE INBOX</p>
          <h1>All your comments, DMs and posts in one place.</h1>
          <p className="landing-intro">
            Connect YouTube, Facebook, Instagram, TikTok and Gmail. Read, filter and reply from one clean inbox.
          </p>
          <PlatformMarks />
          <ul className="landing-features">
            {features.map(({ icon: Icon, text }) => (
              <li key={text}><Icon aria-hidden="true" /><span>{text}</span></li>
            ))}
          </ul>
        </div>

        <section className="landing-signin-card" aria-labelledby="landing-signin-title">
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

      <section className="landing-how landing-container" aria-labelledby="landing-how-title">
        <div className="landing-section-heading">
          <p className="landing-eyebrow"><span /> SIMPLE BY DESIGN</p>
          <h2 id="landing-how-title">How it works</h2>
        </div>
        <ol className="landing-steps">
          <li><span>01</span><div><h3>Sign in</h3><p>Use your Google or Facebook account to get started.</p></div><Check /></li>
          <li><span>02</span><div><h3>Connect your accounts</h3><p>Choose the platforms you want to bring together.</p></div><Check /></li>
          <li><span>03</span><div><h3>Read and reply in one place</h3><p>Keep every conversation moving from one clean inbox.</p></div><Check /></li>
        </ol>
      </section>

      <section className="landing-preview-section landing-container" aria-labelledby="landing-preview-title">
        <div className="landing-preview-intro">
          <p className="landing-eyebrow"><span /> A CLEARER WAY TO CONNECT</p>
          <h2 id="landing-preview-title">Less switching.<br />More meaningful replies.</h2>
          <p>Bring conversations together and see what needs your attention at a glance.</p>
        </div>
        <InboxPreview />
      </section>

      <footer className="landing-footer landing-container">
        <Link className="landing-footer-brand" href="/">Social Inbox</Link>
        <nav aria-label="Legal">
          <Link href="/privacy">Privacy Policy</Link>
          <Link href="/terms">Terms of Service</Link>
          <Link href="/data-deletion">Data Deletion</Link>
          <Link href="/notices">Notices &amp; Info</Link>
        </nav>
        <span>© 2026 Social Inbox</span>
      </footer>
    </main>
  );
}
