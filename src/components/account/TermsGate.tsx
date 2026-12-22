"use client";

import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { afterDeleted } from "@/lib/accounts/after-deleted";
import { deleteAccount, deleteErrorMessage } from "@/lib/accounts/delete-account";
import { forgetAllPartialImports } from "@/lib/accounts/import-plan";
import { acceptTerms, getTermsStatus, type TermsStatus } from "@/lib/accounts/terms";
import { resetChildGradesSyncs } from "@/lib/grades/use-child-grades";
import { resetChildPlanSyncs } from "@/lib/journey/use-child-plan";
import { createClient } from "@/lib/supabase/client";

const RETRY_MS = 3000;
const MAX_TRIES = 5;

// Asks a signed-in person to agree to the terms, over whatever page they landed on, before they
// can use anything that needs an account. Reads the session from cookies: no network call when
// signed out. The two policies stay readable.
export function TermsGate() {
  const pathname = usePathname();
  const [userId, setUserId] = useState<string | null>(null);
  const [status, setStatus] = useState<({ userId: string } & TermsStatus) | null>(null);

  useEffect(() => {
    let active = true;
    const { auth } = createClient();
    auth.getSession().then(({ data }) => {
      if (active) setUserId(data.session?.user.id ?? null);
    });
    const { data } = auth.onAuthStateChange((_event, session) => setUserId(session?.user.id ?? null));
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = async (tries: number) => {
      try {
        const s = await getTermsStatus();
        if (active) setStatus({ userId, ...s });
      } catch {
        // Can't tell yet. Don't lock out someone who has agreed; ask again shortly.
        if (active && tries < MAX_TRIES) timer = setTimeout(() => void check(tries + 1), RETRY_MS);
      }
    };
    void check(1);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [userId]);

  if (!userId || status?.userId !== userId || status.accepted) return null;
  if (pathname === "/terms" || pathname === "/privacy") return null;
  return (
    <TermsDialog
      canDelete={status.canDelete}
      onAccepted={() => setStatus({ userId, accepted: true, canDelete: false })}
    />
  );
}

function TermsDialog({ canDelete, onAccepted }: { canDelete: boolean; onAccepted: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState<"accept" | "decline" | null>(null);
  const [error, setError] = useState<string | null>(null);

  // showModal makes the page behind it unreachable by mouse, keyboard and screen reader.
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  const accept = async () => {
    if (!checked || busy) return;
    setBusy("accept");
    setError(null);
    try {
      await acceptTerms();
      onAccepted();
    } catch {
      setBusy(null);
      setError("Couldn't save that. Check your connection and try again.");
    }
  };

  const decline = async () => {
    if (busy) return;
    setBusy("decline");
    setError(null);
    if (canDelete) {
      try {
        // Rechecks on the server: if anything has been saved since, it refuses.
        await deleteAccount({ deletesFamily: true, children: [], studentLogins: 0 });
      } catch (err) {
        setBusy(null);
        setError(deleteErrorMessage(err));
        return;
      }
      await afterDeleted();
      return;
    }
    const { error: signOutError } = await createClient().auth.signOut({ scope: "local" });
    if (signOutError) {
      setBusy(null);
      setError("Couldn't sign out. Please try again.");
      return;
    }
    resetChildPlanSyncs();
    resetChildGradesSyncs();
    forgetAllPartialImports();
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => e.preventDefault()}
      // Chrome closes a dialog on a second Escape even when cancel is refused: open it again.
      onClose={() => ref.current?.showModal()}
      className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-lg border border-border bg-white p-6 text-text shadow-lg backdrop:bg-black/50"
    >
      <h2 id={titleId} className="font-[family-name:var(--font-heading)] text-3xl text-mountie-blue">
        Before you start
      </h2>
      <p className="mt-2 text-[15px] leading-relaxed">
        This is an unofficial guide made by a parent, not by Montclair High School. We work to get it
        right, but some things may be wrong or out of date, and courses and requirements can change
        without notice. <strong>Check anything important with your school counselor.</strong>{" "}
        We&apos;re not responsible for decisions based on this site.
      </p>
      <label className="mt-4 flex items-start gap-3 rounded-lg border border-border p-3 text-[15px] leading-relaxed">
        <input
          type="checkbox"
          checked={checked}
          disabled={busy !== null}
          onChange={(e) => setChecked(e.target.checked)}
          className="mt-1 h-4 w-4 shrink-0"
        />
        <span>
          I&apos;m 13 or older, and I agree to the{" "}
          <a href="/terms" target="_blank" className="text-mountie-blue underline">
            Terms
          </a>{" "}
          and{" "}
          <a href="/privacy" target="_blank" className="text-mountie-blue underline">
            Privacy Policy
          </a>
          . I&apos;ll only add myself or children I&apos;m the parent or guardian of.
        </span>
      </label>
      {error && (
        <p role="alert" className="mt-3 text-[15px] text-red-700">
          {error}
        </p>
      )}
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={accept}
          disabled={!checked || busy !== null}
          className="rounded-lg bg-mountie-blue px-4 py-2 text-[15px] font-medium text-white hover:bg-mountie-dark disabled:opacity-60"
        >
          {busy === "accept" ? "Saving…" : "Continue"}
        </button>
        <button
          type="button"
          onClick={decline}
          disabled={busy !== null}
          className="rounded-lg px-3 py-2 text-[15px] font-medium text-text-muted hover:bg-warm-gray disabled:opacity-60"
        >
          {canDelete
            ? busy === "decline" ? "Deleting…" : "Cancel and delete my login"
            : "Sign out"}
        </button>
      </div>
    </dialog>
  );
}
