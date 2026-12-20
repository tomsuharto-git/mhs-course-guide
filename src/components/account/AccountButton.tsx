"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { accountsEnabled } from "@/lib/accounts-enabled";
import { authCallbackUrl } from "@/lib/auth/safe-next";
import { createClient } from "@/lib/supabase/client";

type Variant = "desktop" | "mobile";

// Header sign-in control. Renders nothing (and creates no Supabase client) while
// accounts are off. Reads the session from cookies only: no network call when signed out.
export function AccountButton({ variant = "desktop" }: { variant?: Variant }) {
  if (!accountsEnabled) return null;
  return <AccountButtonInner variant={variant} />;
}

function AccountButtonInner({ variant }: { variant: Variant }) {
  const [supabase] = useState(() => createClient());
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSession(data.session);
      setReady(true);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      setReady(true);
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [supabase]);

  // Close the menu on outside click or Escape.
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const signInWithGoogle = async () => {
    setBusy(true);
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: authCallbackUrl(location.origin, location),
      },
    });
    // On success the browser is already leaving for Google.
    if (error) {
      setBusy(false);
      location.assign("/auth/error");
    }
  };

  const signOut = async () => {
    setBusy(true);
    await supabase.auth.signOut();
    setBusy(false);
    setOpen(false);
  };

  // Hold the space while the cookie session is read, so the header doesn't jump.
  if (!ready) {
    return <div aria-hidden className={variant === "desktop" ? "w-16 h-8 ml-2" : "h-10"} />;
  }

  const panelClass =
    variant === "desktop"
      ? "absolute right-0 top-full mt-2 w-64 rounded-xl border border-border bg-white shadow-lg p-3 z-50"
      : "mt-1 rounded-xl border border-border bg-white p-3";

  if (!session) {
    return (
      <div ref={rootRef} className={variant === "desktop" ? "relative ml-2" : "pt-1"}>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className={
            variant === "desktop"
              ? "px-3 py-1.5 rounded-md text-sm font-medium text-white bg-mountie-blue hover:bg-mountie-dark transition-colors"
              : "w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium text-mountie-blue hover:bg-warm-gray"
          }
        >
          Sign in
        </button>
        {open && (
          <div className={panelClass}>
            <button
              type="button"
              onClick={signInWithGoogle}
              disabled={busy}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-border text-sm font-medium text-text hover:bg-warm-gray disabled:opacity-60 transition-colors"
            >
              <GoogleMark />
              {busy ? "Opening Google…" : "Continue with Google"}
            </button>
            <p className="mt-2 text-xs text-text-muted leading-snug">
              For MHS families. Students can sign in too; a parent can link you to your profile.
            </p>
          </div>
        )}
      </div>
    );
  }

  const meta = session.user.user_metadata ?? {};
  const name: string = meta.full_name ?? meta.name ?? session.user.email ?? "";
  const avatarUrl: string | undefined = meta.avatar_url ?? meta.picture;

  return (
    <div ref={rootRef} className={variant === "desktop" ? "relative ml-2" : "pt-1"}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label="Account menu"
        className={
          variant === "desktop"
            ? "flex items-center rounded-full focus-visible:outline-2"
            : "w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium text-text hover:bg-warm-gray"
        }
      >
        <Avatar url={avatarUrl} name={name} />
        {variant === "mobile" && <span className="truncate">{name || "Account"}</span>}
      </button>
      {open && (
        <div className={panelClass}>
          {name && <p className="px-2 pb-2 text-xs text-text-muted truncate">{name}</p>}
          <Link
            href="/account"
            onClick={() => setOpen(false)}
            className="block px-2 py-2 rounded-lg text-sm font-medium text-text hover:bg-warm-gray"
          >
            Your family
          </Link>
          <button
            type="button"
            onClick={signOut}
            disabled={busy}
            className="w-full text-left px-2 py-2 rounded-lg text-sm font-medium text-text-muted hover:bg-warm-gray disabled:opacity-60"
          >
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}

function Avatar({ url, name }: { url?: string; name: string }) {
  const [failed, setFailed] = useState(false);
  const initial = (name.trim()[0] ?? "?").toUpperCase();
  if (url && !failed) {
    return (
      // Google avatar host isn't in next.config images; a plain img keeps this self-contained.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={url}
        alt=""
        width={32}
        height={32}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="w-8 h-8 rounded-full object-cover border border-border"
      />
    );
  }
  return (
    <span className="w-8 h-8 rounded-full bg-mountie-blue text-white text-sm font-medium flex items-center justify-center">
      {initial}
    </span>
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
