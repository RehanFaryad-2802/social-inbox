import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import Providers from "@/components/providers";
import AppNavigation from "@/components/app-navigation";
import UnreadCountProvider from "@/components/unread-count-provider";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "social-inbox",
  description: "One inbox for comments and direct messages.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

const themeBootstrap = `(() => {
  const root = document.documentElement;
  let theme = "system";
  try {
    const saved = window.localStorage.getItem("social-inbox-theme");
    if (saved === "light" || saved === "dark" || saved === "system") theme = saved;
  } catch {}
  let prefersDark = false;
  try {
    prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  } catch {}
  root.dataset.theme = theme === "system" ? (prefersDark ? "dark" : "light") : theme;
  root.style.colorScheme = theme === "system" ? "light dark" : theme;
})();`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootstrap }} />
      </head>
      <body className="min-h-full">
        <Providers>
          <UnreadCountProvider>
            <AppNavigation />
            <div className="app-page-content">{children}</div>
          </UnreadCountProvider>
        </Providers>
      </body>
    </html>
  );
}
