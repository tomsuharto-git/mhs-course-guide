"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  deleteAccount,
  deleteErrorMessage,
  joinNames,
  previewDeletion,
  type DeletionPreview,
} from "@/lib/accounts/delete-account";
import { setActiveChildId } from "@/lib/accounts/active-child";
import { INVITE_TOKEN_KEY, JOIN_NOTICE_KEY, nav, type Role } from "@/lib/accounts/family";
import { forgetAllPartialImports, forgetDeviceOffers } from "@/lib/accounts/import-plan";
import { resetChildPlanSyncs } from "@/lib/journey/use-child-plan";
import { resetChildGradesSyncs } from "@/lib/grades/use-child-grades";
import { DownloadData } from "./DownloadData";

const BACKUPS = "Backups keep a copy for up to 8 weeks. A plan saved on this device without signing in isn't affected.";
const PREVIEW_ERROR = "Couldn't check what would be deleted. Try again.";

/**
 * The confirmation's main line, from the preview the server gave when the dialog opened.
 * The preview lists children only when the family goes, so a co-parent's line uses the
 * children the family page has loaded.
 */
function mainCopy(role: Role, preview: DeletionPreview, childCount: number): string {
  if (role === "student") return "This deletes your login. Your profile, plan and grades stay with your family.";
  if (!preview.deletesFamily) {
    return childCount === 0
      ? "This deletes your account. Your family stays with the other parent."
      : "This deletes your account. The children, their plans and grades stay with the other parent.";
  }
  if (preview.children.length === 0) return "This deletes your account. It can't be undone.";
  const names = joinNames(preview.children.map((c) => c.name));
  return `This deletes your account and everything saved for ${names}: plans, grades and photos. It can't be undone.`;
}

function studentsCopy(n: number): string {
  return `${n} linked student ${n === 1 ? "login" : "logins"} will lose this too. They can still sign in, but start empty.`;
}

// "Delete my account" on the family page, and its two-step confirmation: what goes, a
// download first, then type "delete". Only rendered when accounts are on (FamilyPage).
export function DeleteAccount({ role, childCount }: { role: Role; childCount: number }) {
  const [preview, setPreview] = useState<DeletionPreview | null>(null);
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Guards against a second click before the busy state has rendered.
  const deleting = useRef(false);
  const fieldRef = useRef<HTMLInputElement>(null);
  const openRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  const [failures, setFailures] = useState(0);
  const textId = useId();
  const fieldId = useId();
  const studentsId = useId();
  const backupsId = useId();

  // Focus moves into the dialog when it opens, and back to the button when it closes.
  useEffect(() => {
    if (preview) fieldRef.current?.focus();
    else if (wasOpen.current) openRef.current?.focus();
    wasOpen.current = preview !== null;
  }, [preview]);

  // After a failed delete the field is enabled again: put focus back where the person was.
  useEffect(() => {
    if (failures > 0) fieldRef.current?.focus();
  }, [failures]);

  const open = async () => {
    if (opening) return;
    setOpening(true);
    setOpenError(null);
    try {
      setPreview(await previewDeletion());
    } catch {
      setOpenError(PREVIEW_ERROR);
    } finally {
      setOpening(false);
    }
  };

  const close = () => {
    if (deleting.current) return;
    setPreview(null);
    setTyped("");
    setError(null);
    setFailures(0);
  };

  const confirmed = typed.trim().toLowerCase() === "delete";

  const run = async () => {
    if (!preview || !confirmed || deleting.current) return;
    deleting.current = true;
    setBusy(true);
    setError(null);
    try {
      await deleteAccount(preview);
    } catch (err) {
      deleting.current = false;
      setBusy(false);
      setError(deleteErrorMessage(err));
      setFailures((n) => n + 1);
      return;
    }
    await afterDeleted();
  };

  if (!preview) {
    return (
      <>
        <div className="mt-3">
          <DownloadData />
        </div>
        <div className="mt-6">
          <button
            ref={openRef}
            type="button"
            onClick={open}
            disabled={opening}
            className="text-sm font-medium text-text-muted underline underline-offset-2 hover:text-red-700 disabled:opacity-60"
          >
            Delete my account
          </button>
          {openError && (
            <p role="alert" className="mt-2 text-sm text-red-700">
              {openError}
            </p>
          )}
        </div>
      </>
    );
  }

  const showStudents = role === "parent" && preview.deletesFamily && preview.studentLogins > 0;

  return (
    <div
      role="dialog"
      aria-labelledby={textId}
      aria-describedby={showStudents ? `${studentsId} ${backupsId}` : backupsId}
      onKeyDown={(e) => {
        if (e.key === "Escape") close();
      }}
      className="mt-6 rounded-lg border border-red-200 bg-red-50 p-4"
    >
      <p id={textId} className="text-sm text-text">
        {mainCopy(role, preview, childCount)}
      </p>
      {showStudents && (
        <p id={studentsId} className="mt-2 text-sm text-text">
          {studentsCopy(preview.studentLogins)}
        </p>
      )}
      <p id={backupsId} className="mt-2 text-sm text-text-muted">
        {BACKUPS}
      </p>

      <div className="mt-4">
        <DownloadData />
      </div>

      <label htmlFor={fieldId} className="mt-4 block text-sm font-medium text-text">
        Type delete to confirm
      </label>
      <input
        id={fieldId}
        ref={fieldRef}
        type="text"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        value={typed}
        disabled={busy}
        onChange={(e) => setTyped(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") void run();
        }}
        className="mt-1 w-full max-w-xs rounded-lg border border-border bg-white px-3 py-1.5 text-sm text-text disabled:opacity-60"
      />

      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}

      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={run}
          disabled={busy || !confirmed}
          className="px-3 py-1.5 rounded-lg bg-red-700 text-white text-sm font-medium hover:bg-red-800 disabled:opacity-60"
        >
          {busy ? "Deleting…" : "Delete permanently"}
        </button>
        <button
          type="button"
          onClick={close}
          disabled={busy}
          className="px-3 py-1.5 rounded-lg text-sm font-medium text-text hover:bg-white"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

// The account is gone. Stop every child's saves first, so nothing retries and the page has no
// unsaved edits to ask "Leave site?" about, then forget this browser's session and go home.
// Every key that carries the user's id goes too, and the invite and join-notice keys. The
// device plan (mhs-journey-plan) belongs to the browser, not the account: it stays.
async function afterDeleted(): Promise<void> {
  resetChildPlanSyncs();
  resetChildGradesSyncs();
  forgetAllPartialImports();
  const supabase = createClient();
  let userId: string | undefined;
  try {
    userId = (await supabase.auth.getSession()).data.session?.user.id;
  } catch {
    // No session to read: there is no active-child key to find either.
  }
  try {
    // The server no longer knows this user, so a local sign-out is all there is; its result
    // doesn't matter.
    await supabase.auth.signOut({ scope: "local" });
  } catch {
    // Nothing to do: the session can't be used any more.
  }
  if (userId) {
    setActiveChildId(userId, null);
    forgetDeviceOffers(userId);
  }
  try {
    sessionStorage.removeItem(INVITE_TOKEN_KEY);
    sessionStorage.removeItem(JOIN_NOTICE_KEY);
  } catch {
    // Storage refused: nothing was stored there.
  }
  nav.go("/");
}
