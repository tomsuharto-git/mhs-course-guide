"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { Child } from "@/lib/accounts/children";
import { Confirm } from "./Confirm";
import {
  createInvite,
  familyErrorMessage,
  leaveFamily,
  listMembers,
  listOpenInvites,
  nav,
  removeStudent,
  revokeInvite,
  type Member,
  type Membership,
  type OpenInvite,
  type Role,
} from "@/lib/accounts/family";

const HEADING = "text-3xl sm:text-4xl font-[family-name:var(--font-heading)] text-text ";
const PRIMARY =
  "px-4 py-2 rounded-lg bg-mountie-blue text-white text-[15px] font-medium hover:bg-mountie-dark transition-colors disabled:opacity-60";
const SECONDARY =
  "px-3 py-1.5 rounded-lg border border-border text-[15px] font-medium text-text hover:bg-warm-gray disabled:opacity-60";
const QUIET = "px-3 py-1.5 rounded-lg text-[15px] font-medium text-text-muted hover:text-red-700 hover:bg-warm-gray";

const LINK_NOTE =
  "Send this link to the person you're inviting. It works once and expires in 7 days. You won't see it again here; if it's lost, cancel it and make a new one.";

function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function memberName(m: Member): string {
  return m.name || m.email || "A member";
}

type Props = { membership: Membership; kids: Child[] };

/**
 * The link just created, shown once, with its invite's id. `since` is the first list load
 * started after it was made: a load from before can't know about it, so only a later load
 * without that id (cancelled here or elsewhere) clears the link.
 */
type Shown = { id: string; url: string; role: Role; since: number };

// Members, invites and leaving, on /account. Parents only: a student never renders this
// (and row-level security would show a student only their own row anyway).
export function FamilyMembers({ membership, kids }: Props) {
  const [members, setMembers] = useState<Member[] | null>(null);
  const [invites, setInvites] = useState<OpenInvite[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [shown, setShown] = useState<Shown | null>(null);
  const alive = useRef(true);
  const loads = useRef(0);

  const childName = useCallback(
    (id: string | null) => kids.find((c) => c.id === id)?.display_name ?? null,
    [kids],
  );

  const loadMembers = useCallback(() => {
    listMembers().then(
      (rows) => {
        if (!alive.current) return;
        setMembers(rows);
        setLoadError(null);
      },
      (err) => {
        if (alive.current) setLoadError(familyErrorMessage(err));
      },
    );
  }, []);

  const loadInvites = useCallback(() => {
    const n = ++loads.current;
    listOpenInvites().then(
      (rows) => {
        if (!alive.current) return;
        setInvites(rows);
        setShown((current) =>
          current && n >= current.since && !rows.some((r) => r.id === current.id) ? null : current,
        );
      },
      () => {
        // The list is a convenience: a failed load keeps what it had.
        // TODO(ui): say when the open-invite list couldn't load.
      },
    );
  }, []);

  useEffect(() => {
    alive.current = true;
    loadMembers();
    loadInvites();
    return () => {
      alive.current = false;
    };
  }, [loadMembers, loadInvites]);

  const parents = members?.filter((m) => m.role === "parent").length ?? 0;

  return (
    <>
      <section className="mt-12">
        <h2 className={HEADING}>Family members</h2>
        {loadError ? (
          <div className="mt-4" role="alert">
            <p className="text-[15px] text-red-700">{loadError}</p>
            <button type="button" onClick={() => loadMembers()} className={`mt-2 ${SECONDARY}`}>
              Try again
            </button>
          </div>
        ) : members === null ? (
          <p className="mt-4 text-text-muted" aria-live="polite">
            Loading…
          </p>
        ) : (
          <ul className="mt-4 space-y-3">
            {members.map((m) => (
              <MemberRow
                key={m.userId}
                member={m}
                isYou={m.userId === membership.userId}
                childName={childName(m.childId)}
                onRemoved={() => loadMembers()}
              />
            ))}
          </ul>
        )}
      </section>

      <InviteSection
        kids={kids}
        link={shown ? { url: shown.url, role: shown.role } : null}
        onCreating={() => setShown(null)}
        onCreated={(id, url, role) => {
          setShown({ id, url, role, since: loads.current + 1 });
          loadInvites();
        }}
      />

      {invites.length > 0 && (
        <section className="mt-12">
          <h2 className={HEADING}>Open invites</h2>
          <ul className="mt-4 space-y-3">
            {invites.map((inv) => (
              <InviteRow key={inv.id} invite={inv} childName={childName(inv.childId)} onRevoked={() => loadInvites()} />
            ))}
          </ul>
        </section>
      )}

      {parents >= 2 && <LeaveFamily />}
    </>
  );
}

function MemberRow({
  member,
  isYou,
  childName,
  onRemoved,
}: {
  member: Member;
  isYou: boolean;
  childName: string | null;
  onRemoved: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirmId = useId();
  const name = memberName(member);
  const role = member.role === "parent" ? "Parent" : childName ? `Student · ${childName}` : "Student";

  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      await removeStudent(member.userId);
      onRemoved();
    } catch (err) {
      setError(familyErrorMessage(err));
      setBusy(false);
    }
  };

  return (
    <li className="border-t border-border py-4">
      <div className="flex items-center gap-4">
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-text truncate">
            {name}
            {isYou && <span className="font-normal text-text-muted"> (you)</span>}
          </p>
          {member.name && member.email && <p className="text-[15px] text-text-muted truncate">{member.email}</p>}
          <p className="text-[15px] text-text-muted">{role}</p>
        </div>
        {member.role === "student" && !confirming && (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            aria-label={`Remove ${name}`}
            className={`shrink-0 ${QUIET}`}
          >
            Remove
          </button>
        )}
      </div>
      {confirming && (
        <Confirm
          id={confirmId}
          text={`Remove ${name}? They lose access to ${childName ?? "their child"}'s profile. The profile and its data stay.`}
          action="Remove"
          busyAction="Removing…"
          busy={busy}
          error={error}
          onConfirm={remove}
          onCancel={() => {
            setConfirming(false);
            setError(null);
          }}
        />
      )}
    </li>
  );
}

function InviteSection({
  kids,
  link,
  onCreating,
  onCreated,
}: {
  kids: Child[];
  link: { url: string; role: Role } | null;
  onCreating: () => void;
  onCreated: (id: string, url: string, role: Role) => void;
}) {
  const [childId, setChildId] = useState(kids[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const selectId = useId();
  // A child deleted since the select was set falls back to the first one.
  const chosen = kids.some((c) => c.id === childId) ? childId : (kids[0]?.id ?? "");

  const create = async (role: Role, forChild?: string) => {
    setBusy(true);
    setError(null);
    onCreating();
    try {
      const { id, url } = await (forChild ? createInvite(role, forChild) : createInvite(role));
      onCreated(id, url, role);
    } catch (err) {
      setError(familyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mt-12">
      <h2 className={HEADING}>Invite</h2>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => void create("parent")} disabled={busy} className={PRIMARY}>
          Invite a parent
        </button>
      </div>
      {kids.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <label htmlFor={selectId} className="sr-only">
            Student&apos;s profile
          </label>
          <select
            id={selectId}
            value={chosen}
            onChange={(e) => setChildId(e.target.value)}
            className="px-3 py-2 rounded-lg border border-border bg-white text-[15px] text-text"
          >
            {kids.map((c) => (
              <option key={c.id} value={c.id}>
                {c.display_name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void create("student", chosen)}
            disabled={busy || !chosen}
            className={SECONDARY}
          >
            Link a student login
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-3 text-[15px] text-red-700">
          {error}
        </p>
      )}
      {link && <NewLink url={link.url} role={link.role} />}
    </section>
  );
}

const INVITE_SUBJECT = "Join our family on MHS Course Guide";

// The invite message. The link line comes last-but-two so Share can send the link on its own.
function inviteText(role: Role, linkLine: string): string {
  const first =
    role === "student"
      ? "I'd like you to link your MHS Course Guide login to your profile, so you can see your plan and grades."
      : "I'd like you to join our family on MHS Course Guide, so we can plan courses and keep track of grades together.";
  return `${first}\n\n${linkLine}\n\nIt works once and expires in 7 days.\n\nMHS Course Guide is an unofficial guide made by a parent. It is not affiliated with Montclair High School.`;
}

const EMAIL_ERROR = "Check the email address.";
const SHARE_ERROR = "Couldn't open sharing. Copy the link instead.";

function NewLink({ url, role }: { url: string; role: Role }) {
  const [copied, setCopied] = useState(false);
  // The address lives only in this field. It is never saved, logged or sent anywhere by the site.
  const [emailProblem, setEmailProblem] = useState(false);
  const [shareError, setShareError] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const emailId = useId();
  const problemId = useId();
  const fieldRef = useRef<HTMLInputElement>(null);
  const fieldId = useId();

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(t);
  }, [copied]);

  // This panel only appears after the parent makes an invite, so it never renders on the server.
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  const email = () => {
    const field = emailRef.current;
    if (!field || !field.checkValidity()) {
      setEmailProblem(true);
      field?.focus();
      return;
    }
    setEmailProblem(false);
    // Keep the @ literal: it reads better in the mail app and every client accepts it.
    const to = encodeURIComponent(field.value.trim()).replace(/%40/g, "@");
    const body = inviteText(role, `Open this link and sign in with Google:\n${url}`);
    nav.mail(`mailto:${to}?subject=${encodeURIComponent(INVITE_SUBJECT)}&body=${encodeURIComponent(body)}`);
  };

  const share = async () => {
    setShareError(false);
    try {
      await navigator.share({
        title: INVITE_SUBJECT,
        text: inviteText(role, "Open this link and sign in with Google."),
        url,
      });
    } catch (err) {
      // Closing the share sheet is not an error.
      if ((err as { name?: string } | null)?.name === "AbortError") return;
      setShareError(true);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      // No clipboard access: select the link so it can be copied by hand.
      fieldRef.current?.select();
    }
  };

  return (
    <div className="mt-4 rounded-lg border border-border bg-warm-gray p-4">
      <label htmlFor={fieldId} className="sr-only">
        Invite link
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          ref={fieldRef}
          id={fieldId}
          type="text"
          readOnly
          value={url}
          onFocus={(e) => e.currentTarget.select()}
          className="min-w-0 flex-1 px-3 py-2 rounded-lg border border-border bg-white text-[15px] text-text"
        />
        <button type="button" onClick={() => void copy()} className={PRIMARY}>
          {copied ? "Copied" : "Copy link"}
        </button>
      </div>
      <p className="mt-3 text-[15px] text-text">{LINK_NOTE}</p>
      <div className="mt-4 border-t border-border pt-4">
        <label htmlFor={emailId} className="block text-[15px] font-medium text-text">
          Their email (optional)
        </label>
        <form
          className="mt-1 flex flex-wrap gap-2"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            email();
          }}
        >
          <input
            ref={emailRef}
            id={emailId}
            type="email"
            autoComplete="off"
            onChange={() => setEmailProblem(false)}
            aria-invalid={emailProblem || undefined}
            aria-describedby={emailProblem ? problemId : undefined}
            className="min-w-0 flex-1 px-3 py-2 rounded-lg border border-border bg-white text-[15px] text-text"
          />
          <button type="submit" className={SECONDARY}>
            Email it
          </button>
          {canShare && (
            <button type="button" onClick={() => void share()} className={SECONDARY}>
              Share…
            </button>
          )}
        </form>
        <p id={problemId} aria-live="polite" className="mt-2 text-[15px] text-red-700 empty:hidden">
          {emailProblem ? EMAIL_ERROR : shareError ? SHARE_ERROR : null}
        </p>
        <p className="mt-2 text-[15px] text-text-muted">Nothing opened? Copy the link instead.</p>
      </div>
    </div>
  );
}

function InviteRow({
  invite,
  childName,
  onRevoked,
}: {
  invite: OpenInvite;
  childName: string | null;
  onRevoked: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const label =
    invite.role === "parent" ? "Parent invite" : childName ? `Student invite · ${childName}` : "Student invite";

  const revoke = async () => {
    setBusy(true);
    setError(null);
    try {
      await revokeInvite(invite.id);
      onRevoked();
    } catch (err) {
      setError(familyErrorMessage(err));
      setBusy(false);
    }
  };

  return (
    <li className="border-t border-border py-4">
      <div className="flex items-center gap-4">
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-text">{label}</p>
          <p className="text-[15px] text-text-muted">expires {shortDate(invite.expiresAt)}</p>
        </div>
        <button type="button" onClick={() => void revoke()} disabled={busy} className={`shrink-0 ${QUIET}`}>
          Cancel invite
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-[15px] text-red-700">
          {error}
        </p>
      )}
    </li>
  );
}

function LeaveFamily() {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirmId = useId();

  const leave = async () => {
    setBusy(true);
    setError(null);
    try {
      await leaveFamily();
      // TODO(ui): if the leave-page prompt is cancelled, the join/leave already happened but the button stays busy; recover the UI.
      nav.go("/account");
    } catch (err) {
      setError(familyErrorMessage(err));
      setBusy(false);
    }
  };

  return (
    <section className="mt-12">
      {confirming ? (
        <Confirm
          id={confirmId}
          text="Leave this family? You'll lose access to these children. They stay with the family."
          action="Leave"
          busyAction="Leaving…"
          busy={busy}
          error={error}
          onConfirm={leave}
          onCancel={() => {
            setConfirming(false);
            setError(null);
          }}
        />
      ) : (
        <button type="button" onClick={() => setConfirming(true)} className={SECONDARY}>
          Leave this family
        </button>
      )}
    </section>
  );
}
