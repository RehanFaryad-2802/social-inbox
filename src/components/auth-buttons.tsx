"use client";

import { useState } from "react";
import { signIn, signOut } from "next-auth/react";

function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" className="h-5 w-5" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.7 1.2 9.2 3.6l6.8-6.8C35.9 2.4 30.4 0 24 0 14.6 0 6.5 5.4 2.6 13.3l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5Z" />
      <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.4-4.8 7.1l7.5 5.8c4.4-4.1 7-10.1 7-17.4Z" />
      <path fill="#FBBC05" d="M10.5 28.6a14.5 14.5 0 0 1 0-9.2l-7.9-6.1a24 24 0 0 0 0 21.4l7.9-6.1Z" />
      <path fill="#34A853" d="M24 48c6.5 0 12-2.1 16-6.1l-7.5-5.8c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.6-4.1-13.5-9.9l-7.9 6.1C6.5 42.6 14.6 48 24 48Z" />
    </svg>
  );
}

function FacebookMark() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
      <path fill="currentColor" d="M24 12a12 12 0 1 0-13.9 11.9v-8.4H7.1V12h3V9.3c0-3 1.8-4.7 4.5-4.7 1.3 0 2.6.2 2.6.2v2.9h-1.5c-1.5 0-2 .9-2 1.9V12h3.4l-.5 3.5h-2.9v8.4A12 12 0 0 0 24 12Z" />
    </svg>
  );
}

export default function AuthButtons({
  signedIn = false,
  authError = null,
  landing = false,
}: {
  signedIn?: boolean;
  authError?: string | null;
  landing?: boolean;
}) {
  const [loadingProvider, setLoadingProvider] = useState<"google" | "facebook" | null>(null);
  const [requestError, setRequestError] = useState<string | null>(null);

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

  if (!landing) {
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

  const errorMessage = requestError ??
    (authError === "AccessDenied"
      ? "This account is not invited yet. Ask the owner to add you as a tester."
      : authError
        ? "Sign in failed. Please try again."
        : null);

  const handleSignIn = async (provider: "google" | "facebook") => {
    setLoadingProvider(provider);
    setRequestError(null);
    try {
      const result = await signIn(provider, { callbackUrl: "/" });
      if (result?.error) {
        setRequestError(result.error === "AccessDenied"
          ? "This account is not invited yet. Ask the owner to add you as a tester."
          : "Sign in failed. Please try again.");
        setLoadingProvider(null);
      }
    } catch {
      setRequestError("Sign in failed. Please try again.");
      setLoadingProvider(null);
    }
  };

  return (
    <div className="space-y-3">
      {errorMessage && (
        <p className="landing-auth-error" role="alert">{errorMessage}</p>
      )}
      <button
        type="button"
        onClick={() => void handleSignIn("google")}
        disabled={loadingProvider !== null}
        className="landing-auth-button landing-google-button"
      >
        {loadingProvider === "google" ? <span className="landing-auth-spinner" aria-hidden="true" /> : <GoogleMark />}
        {loadingProvider === "google" ? "Connecting..." : "Continue with Google"}
      </button>
      <button
        type="button"
        onClick={() => void handleSignIn("facebook")}
        disabled={loadingProvider !== null}
        className="landing-auth-button landing-facebook-button"
      >
        {loadingProvider === "facebook" ? <span className="landing-auth-spinner" aria-hidden="true" /> : <FacebookMark />}
        {loadingProvider === "facebook" ? "Connecting..." : "Continue with Facebook"}
      </button>
    </div>
  );
}
