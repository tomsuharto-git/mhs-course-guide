"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { Session } from "@supabase/supabase-js";
import {
  acceptInvite,
  familyErrorMessage,
  INVITE_TOKEN_KEY,
  JOIN_NOTICE_KEY,
  nav,
  previewInvite,
  type InvitePreview,
} from "@/lib/accounts/family";
import { createClient } from "@/lib/supabase/client";
import { GoogleSignIn } from "./GoogleSignIn";

// Re-exported so tests can replace nav.go (the same object FamilyPage uses).
export { nav };

const REFUSED_FINAL = ["expired", "used", "revoked", "invalid"];

const REFUSED_MESSAGES: Record<string, string> = {
  expired: "This invite link has expired.",
  used: "This invite link has already been used.",
  revoked: "This invite was cancelled.",
  invalid: "This invite link is not valid.",
  shared_family: "You share a family with someone else. Leave it before joining another.",
  too_many_children: "Joining would give the family more than 6 children.",
};

const HEADING = "text-3xl sm:text-4xl font-[family-name:var(--font-heading)] text-text ";

function takeToken(): string | null {
  // The token arrives in the fragment. Park it in session storage and clear the address
  // bar first, so sign-in (whose redirect is built from location) never carries it.
  const fromHash = location.hash.replace(/^#/, "");
  if (fromHash) {
    sessionStorage.setItem(INVITE_TOKEN_KEY, fromHash);
    history.replaceState(null, "", location.pathname);
    return fromHash;
  }
  return sessionStorage.getItem(INVITE_TOKEN_KEY);
}

// The /invite page. Only rendered when accounts are enabled (the route 404s otherwise).
export function InvitePage() {
  const [supabase] = useState(() => createClient());
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    // Park the token and clear the address bar now; state is set once the session is known.
    const found = takeToken();
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setToken(found);
      setSession(data.session);
      setReady(true);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      setToken((t) => (t === undefined ? found : t));
      setSession(next);
      setReady(true);
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [supabase]);

  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 py-10 sm:py-14">
      {token === undefined || !ready ? (
        <p className="text-text-muted" aria-live="polite">
          Loading…
        </p>
      ) : token === null ? (
        <Message heading="This link isn't complete">
          Ask the person who invited you to send the whole link again.
        </Message>
      ) : session ? (
        <Invite key={session.user.id} token={token} />
      ) : (
        <div className="max-w-md">
          <h1 className={HEADING}>You&apos;ve been invited</h1>
          <p className="mt-3 text-text-muted">Sign in with Google to see the invite.</p>
          <div className="mt-6 max-w-xs">
            <GoogleSignIn />
          </div>
        </div>
      )}
    </div>
  );
}

function Message({ heading, children }: { heading: string; children?: React.ReactNode }) {
  return (
    <div className="max-w-md">
      <h1 className={HEADING}>{heading}</h1>
      {children ? <p className="mt-3 text-text-muted">{children}</p> : null}
    </div>
  );
}

const linkClass =
  "inline-block mt-6 px-4 py-2 rounded-lg bg-mountie-blue text-white text-[15px] font-medium hover:bg-mountie-dark transition-colors";

function Invite({ token }: { token: string }) {
  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const joining = useRef(false);

  useEffect(() => {
    let active = true;
    previewInvite(token)
      .then((p) => {
        if (!active) return;
        // A dead link is of no further use: forget it.
        if (REFUSED_FINAL.includes(p.status) || p.status === "already_member") sessionStorage.removeItem(INVITE_TOKEN_KEY);
        setPreview(p);
      })
      .catch((err) => {
        if (active) setLoadError(familyErrorMessage(err));
      });
    return () => {
      active = false;
    };
  }, [token]);

  if (loadError) {
    return (
      <p role="alert" className="text-[15px] text-red-700">
        {loadError}
      </p>
    );
  }
  if (!preview) {
    return (
      <p className="text-text-muted" aria-live="polite">
        Loading…
      </p>
    );
  }

  if (preview.status === "already_member") {
    return (
      <div className="max-w-md">
        <h1 className={HEADING}>You&apos;re already in this family</h1>
        <Link href="/account" className={linkClass}>
          Go to your family
        </Link>
      </div>
    );
  }
  if (preview.status === "shared_family" || preview.status === "too_many_children") {
    return (
      <div className="max-w-md">
        <h1 className={HEADING}>You can&apos;t join yet</h1>
        <p className="mt-3 text-text-muted">{REFUSED_MESSAGES[preview.status]}</p>
        <Link href="/account" className={linkClass}>
          Go to your family
        </Link>
      </div>
    );
  }
  if (preview.status !== "ok") {
    return (
      <div className="max-w-md">
        <h1 className={HEADING}>This invite can&apos;t be used</h1>
        <p className="mt-3 text-text-muted">{REFUSED_MESSAGES[preview.status] ?? REFUSED_MESSAGES.invalid}</p>
        <p className="mt-1 text-text-muted">Ask for a new link.</p>
      </div>
    );
  }

  const student = preview.role === "student";
  const n = preview.movesChildren;

  const join = async () => {
    if (joining.current) return;
    joining.current = true;
    setBusy(true);
    setError(null);
    try {
      // Never retried: the link is single-use.
      // TODO(ui): if accept_invite succeeded but the response was lost, a retry says "already in this family" and photos are not re-uploaded.
      const result = await acceptInvite(token);
      // TODO(ui): tell the receiving parents when a student's own profiles moved in.
      sessionStorage.removeItem(INVITE_TOKEN_KEY);
      // A student can't re-add photos from Your family, so they get no notice.
      if (result.photosLost > 0 && !student) {
        const count = result.photosLost;
        sessionStorage.setItem(
          JOIN_NOTICE_KEY,
          `${count} ${count === 1 ? "photo" : "photos"} couldn't be moved. Add them again from Your family.`,
        );
      }
      // TODO(ui): if the leave-page prompt is cancelled, the join/leave already happened but the button stays busy; recover the UI.
      nav.go(result.role === "student" ? "/planner" : "/account");
    } catch (err) {
      setError(familyErrorMessage(err));
      joining.current = false;
      setBusy(false);
    }
  };

  const notNow = () => {
    sessionStorage.removeItem(INVITE_TOKEN_KEY);
    nav.go("/");
  };

  return (
    <div className="max-w-md">
      <h1 className={HEADING}>
        {student
          ? preview.childName
            ? `Link your login to ${preview.childName}'s profile`
            : "Link your login to your profile"
          : preview.inviterName
            ? `Join ${preview.inviterName}'s family`
            : "Join this family"}
      </h1>
      <p className="mt-3 text-text-muted">
        {student
          ? `You'll see your own plan, grades and GPA, and can edit them. ${preview.inviterName ? `${preview.inviterName} and other parents` : "Parents"} in the family will see your changes.`
          : "You'll see and edit the same children's plans and grades."}
      </p>
      {n > 0 ? (
        <p className="mt-3 text-text-muted">
          {student
            ? n === 1
              ? "The profile you made moves to this family for the parents to keep or delete. You won't see it after you link your login, and its photo won't carry over."
              : `The ${n} profiles you made move to this family for the parents to keep or delete. You won't see them after you link your login, and their photos won't carry over.`
            : `The ${n} ${n === 1 ? "profile" : "profiles"} you made will move into this family, with ${n === 1 ? "its" : "their"} plans and grades. Nothing is deleted.`}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-4 text-[15px] text-red-700">
          {error}
        </p>
      ) : null}
      <div className="mt-6 flex gap-3">
        <button
          type="button"
          onClick={join}
          disabled={busy}
          className="px-4 py-2 rounded-lg bg-mountie-blue text-white text-[15px] font-medium hover:bg-mountie-dark disabled:opacity-60 transition-colors"
        >
          {student ? "Link my login" : "Join"}
        </button>
        <button
          type="button"
          onClick={notNow}
          disabled={busy}
          className="px-4 py-2 rounded-lg border border-border bg-white text-[15px] font-medium text-text hover:bg-warm-gray disabled:opacity-60 transition-colors"
        >
          Not now
        </button>
      </div>
    </div>
  );
}
