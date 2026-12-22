"use client";

import Link from "next/link";
import { useState } from "react";
import { authCallbackUrl } from "@/lib/auth/safe-next";
import { currentShareHash } from "@/lib/journey/use-shared-plan";
import { createClient } from "@/lib/supabase/client";

// "Continue with Google" plus the families note. Shared by the header menu and the
// signed-out /account page. Only render it when accountsEnabled is true.
export function GoogleSignIn() {
  const [busy, setBusy] = useState(false);

  const signIn = async () => {
    setBusy(true);
    const { error } = await createClient().auth.signInWithOAuth({
      provider: "google",
      options: {
        // A shared plan being previewed comes back with the visitor (its hash is
        // no longer in the address bar). Nothing is saved on the way.
        redirectTo: authCallbackUrl(location.origin, location, currentShareHash()),
      },
    });
    // On success the browser is already leaving for Google.
    if (error) {
      setBusy(false);
      location.assign("/auth/error");
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={signIn}
        disabled={busy}
        className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-border bg-white text-[15px] font-medium text-text hover:bg-warm-gray disabled:opacity-60 transition-colors"
      >
        <GoogleMark />
        {busy ? "Opening Google…" : "Continue with Google"}
      </button>
      <p className="mt-2 text-[13px] text-text-muted leading-snug">
        For MHS families, ages 13 and up. Students can sign in too; a parent can link you
        to your profile. See the{" "}
        <Link href="/privacy" className="underline">
          privacy policy
        </Link>{" "}
        and{" "}
        <Link href="/terms" className="underline">
          terms
        </Link>
        .
      </p>
    </>
  );
}

function GoogleMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}
