"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import { anyUnsaved, resetChildPlanSyncs } from "@/lib/journey/use-child-plan";
import { resetChildGradesSyncs } from "@/lib/grades/use-child-grades";
import { forgetAllPartialImports } from "@/lib/accounts/import-plan";
import { getMembership, type Role } from "@/lib/accounts/family";
import { ChildSwitcher } from "./ChildSwitcher";
import { GoogleSignIn } from "./GoogleSignIn";

type Variant = "desktop" | "mobile";

// Header sign-in control. Only loaded when accounts are on (see AccountButton).
// Reads the session from cookies only: no network call when signed out.
export default function AccountMenu({ variant = "desktop" }: { variant?: Variant }) {
  const [supabase] = useState(() => createClient());
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [signOutFailed, setSignOutFailed] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const userId = session?.user.id ?? null;
  // The signed-in user's role, for the first link's label. Fetched only when signed in, so
  // a signed-out page makes no Supabase call. A failed load reads as a parent's label.
  const [role, setRole] = useState<{ userId: string; role: Role } | null>(null);
  useEffect(() => {
    if (!userId) return;
    let active = true;
    getMembership().then(
      (m) => {
        if (active) setRole({ userId, role: m.role });
      },
      () => {},
    );
    return () => {
      active = false;
    };
  }, [userId]);
  const isStudent = role?.userId === userId && role?.role === "student";

  // Leaving the site (or reloading) with a child's plan edits still unsaved asks first.
  // Lives here because the header is on every page, and child saves carry on across pages.
  // Asks the stores when the event fires, not what this header last rendered: a page that
  // resets the syncs and navigates at once (deleting an account) must not be asked.
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!anyUnsaved()) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);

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

  // Local scope, as in the callback: it clears this browser's session without waiting
  // on the server, so a failed revoke can't leave someone silently still signed in.
  const signOut = async () => {
    if (anyUnsaved() && !window.confirm("Some changes haven't saved yet. Sign out anyway?")) return;
    setBusy(true);
    setSignOutFailed(false);
    const { error } = await supabase.auth.signOut({ scope: "local" });
    setBusy(false);
    if (error) {
      setSignOutFailed(true);
      return;
    }
    // Signed out: stop every child's saves so nothing retries under the next session.
    resetChildPlanSyncs();
    resetChildGradesSyncs();
    forgetAllPartialImports();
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
            <GoogleSignIn />
          </div>
        )}
      </div>
    );
  }

  const meta = session.user.user_metadata ?? {};
  const name: string = meta.full_name ?? meta.name ?? session.user.email ?? "";
  const avatarUrl: string | undefined = meta.avatar_url ?? meta.picture;

  return (
    <div className={variant === "desktop" ? "flex items-center" : ""}>
      <ChildSwitcher variant={variant} student={isStudent} />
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
              {isStudent ? "Your profile" : "Your family"}
            </Link>
            <Link
              href="/grades"
              onClick={() => setOpen(false)}
              className="block px-2 py-2 rounded-lg text-sm font-medium text-text hover:bg-warm-gray"
            >
              Grades
            </Link>
            <button
              type="button"
              onClick={signOut}
              disabled={busy}
              className="w-full text-left px-2 py-2 rounded-lg text-sm font-medium text-text-muted hover:bg-warm-gray disabled:opacity-60"
            >
              Sign out
            </button>
            {signOutFailed && (
              <p role="alert" className="px-2 pt-1 text-xs text-red-700">
                Couldn&apos;t sign out. Please try again.
              </p>
            )}
          </div>
        )}
      </div>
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
