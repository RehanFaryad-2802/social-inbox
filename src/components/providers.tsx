"use client";

import { SessionProvider } from "next-auth/react";
import type { ReactNode } from "react";
import { ThemeProvider } from "@/components/theme-provider";
import { AiSuggestionsProvider } from "@/components/ai-suggestions-provider";

export default function Providers({ children }: { children: ReactNode }) {
  return (
    <SessionProvider>
      <ThemeProvider>
        <AiSuggestionsProvider>{children}</AiSuggestionsProvider>
      </ThemeProvider>
    </SessionProvider>
  );
}
