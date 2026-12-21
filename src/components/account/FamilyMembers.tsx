"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { Child } from "@/lib/accounts/children";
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

const HEADING = "text-3xl sm:text-4xl font-[family-name:var(--font-heading)] text-text tracking-wide";
const PRIMARY =
  "px-4 py-2 rounded-lg bg-mountie-blue text-white text-sm font-medium hover:bg-mountie-dark transition-colors disabled:opacity-60";
const SECONDARY =
  "px-3 py-1.5 rounded-lg border border-border text-sm font-medium text-text hover:bg-warm-gray disabled:opacity-60";
const QUIET = "px-3 py-1.5 rounded-lg text-sm font-medium text-text-muted hover:text-red-700 hover:bg-warm-gray";

const LINK_NOTE =
  "Send this link to the person you're inviting. It works once and expires in 7 days. You won't see it again here; if it's lost, cancel it and make a new one.";

function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function memberName(m: Member): string {
  return m.name || m.email || "A member";
}

type Props = { membership: Membership; kids: Child[] };

// Members, invites and leaving, on /account. Parents only: a student never renders this
// (and row-level security would show a student only their own row anyway).
export function FamilyMembers({ membership, kids }: Props) {
  const [members, setMembers] = useState<Member[] | null>(null);
  const [invites, setInvites] = useState<OpenInvite[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const alive = useRef(true);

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
    listOpenInvites().then(
      (rows) => {
        if (alive.current) setInvites(rows);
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
            <p className="text-sm text-red-700">{loadError}</p>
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

      <InviteSection kids={kids} onCreated={() => loadInvites()} />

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
    <li className="bg-white border border-border rounded-xl p-4 sm:p-5">
      <div className="flex items-center gap-4">
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-text truncate">
            {name}
            {isYou && <span className="font-normal text-text-muted"> (you)</span>}
          </p>
          {member.name && member.email && <p className="text-sm text-text-muted truncate">{member.email}</p>}
          <p className="text-sm text-text-muted">{role}</p>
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

function InviteSection({ kids, onCreated }: { kids: Child[]; onCreated: () => void }) {
  const [childId, setChildId] = useState(kids[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const selectId = useId();
  // A child deleted since the select was set falls back to the first one.
  const chosen = kids.some((c) => c.id === childId) ? childId : (kids[0]?.id ?? "");

  const create = async (role: Role, forChild?: string) => {
    setBusy(true);
    setError(null);
    setLink(null);
    try {
      const { url } = await (forChild ? createInvite(role, forChild) : createInvite(role));
      setLink(url);
      onCreated();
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
            className="px-3 py-2 rounded-lg border border-border bg-white text-sm text-text"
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
        <p role="alert" className="mt-3 text-sm text-red-700">
          {error}
        </p>
      )}
      {link && <NewLink url={link} />}
    </section>
  );
}

function NewLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  const fieldRef = useRef<HTMLInputElement>(null);
  const fieldId = useId();

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(t);
  }, [copied]);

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
          className="min-w-0 flex-1 px-3 py-2 rounded-lg border border-border bg-white text-sm text-text"
        />
        <button type="button" onClick={() => void copy()} className={PRIMARY}>
          {copied ? "Copied" : "Copy link"}
        </button>
      </div>
      <p className="mt-3 text-sm text-text">{LINK_NOTE}</p>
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
    <li className="bg-white border border-border rounded-xl p-4 sm:p-5">
      <div className="flex items-center gap-4">
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-text">{label}</p>
          <p className="text-sm text-text-muted">expires {shortDate(invite.expiresAt)}</p>
        </div>
        <button type="button" onClick={() => void revoke()} disabled={busy} className={`shrink-0 ${QUIET}`}>
          Cancel invite
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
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

/** An inline confirm in the style of ChildCard's delete confirm. */
export function Confirm({
  id,
  text,
  action,
  busyAction,
  busy,
  error,
  onConfirm,
  onCancel,
}: {
  id: string;
  text: string;
  action: string;
  busyAction: string;
  busy: boolean;
  error: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => cancelRef.current?.focus(), []);
  return (
    <div
      role="alertdialog"
      aria-labelledby={id}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !busy) onCancel();
      }}
      className="mt-4 rounded-lg border border-red-200 bg-red-50 p-4"
    >
      <p id={id} className="text-sm text-text">
        {text}
      </p>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy}
          className="px-3 py-1.5 rounded-lg bg-red-700 text-white text-sm font-medium hover:bg-red-800 disabled:opacity-60"
        >
          {busy ? busyAction : action}
        </button>
        <button
          ref={cancelRef}
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="px-3 py-1.5 rounded-lg text-sm font-medium text-text hover:bg-white"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
