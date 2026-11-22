"use client";

import { signIn, signOut } from "next-auth/react";

export default function AuthButtons({ signedIn = false }: { signedIn?: boolean }) {
  if (signedIn) {
    return (
      <button
        type="button"
        onClick={() => signOut({ callbackUrl: "/" })}
        className="mt-4 h-11 w-full rounded-lg border border-slate-300 text-sm font-semibold text-slate-700"
      >
        Sign out
      </button>
    );
  }

  return (
    <div className="space-y-3">
      <button
        type="button"
        onClick={() => signIn("google", { callbackUrl: "/" })}
        className="h-11 w-full rounded-lg bg-slate-950 text-sm font-semibold text-white"
      >
        Continue with Google
      </button>
      <button
        type="button"
        onClick={() => signIn("facebook", { callbackUrl: "/" })}
        className="h-11 w-full rounded-lg bg-blue-600 text-sm font-semibold text-white"
      >
        Continue with Facebook
      </button>
    </div>
  );
}
