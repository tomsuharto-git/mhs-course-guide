"use client";

import { useCallback, useEffect, useId, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { refreshActiveChildren } from "@/lib/accounts/active-child";
import { childErrorMessage, listChildren, type Child } from "@/lib/accounts/children";
import { familyErrorMessage, JOIN_NOTICE_KEY, leaveFamily, nav } from "@/lib/accounts/family";
import { useMembership } from "@/lib/accounts/use-membership";
import { createClient } from "@/lib/supabase/client";
import { forgetChildPlan } from "@/lib/journey/use-child-plan";
import { forgetChildGrades } from "@/lib/grades/use-child-grades";
import { ChildCard } from "./ChildCard";
import { ChildForm } from "./ChildForm";
import { Confirm } from "./Confirm";
import { DeleteAccount } from "./DeleteAccount";
import { FamilyMembers } from "./FamilyMembers";
import { GoogleSignIn } from "./GoogleSignIn";

const MAX_CHILDREN = 6;

type Editing = { kind: "none" } | { kind: "add" } | { kind: "edit"; id: string };

// The signed-in family page. Only rendered when accounts are enabled (the route 404s otherwise).
export function FamilyPage() {
  const [supabase] = useState(() => createClient());
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);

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

  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 py-10 sm:py-14">
      {!ready ? (
        <p className="text-text-muted" aria-live="polite">
          Loading…
        </p>
      ) : session ? (
        <Family key={session.user.id} userId={session.user.id} />
      ) : (
        <SignedOut />
      )}
    </div>
  );
}

function SignedOut() {
  const [open, setOpen] = useState(false);
  return (
    <div className="max-w-md">
      <h1 className="text-3xl sm:text-4xl font-[family-name:var(--font-heading)] text-text">
        Sign in to save plans for your children
      </h1>
      <ul className="mt-4 list-disc pl-5 space-y-1 text-[15px] text-text-muted">
        <li>A four-year plan for each child, on any device</li>
        <li>The courses they&apos;ve already taken, and what they still need to graduate</li>
        <li>The same plans for a co-parent, and for your student</li>
        <li>Grades too, if you like seeing everything in one place (optional)</li>
      </ul>
      <p className="mt-4 text-[15px] text-text-muted">
        It&apos;s free. The planner and the course guide work without signing in.
      </p>
      {open ? (
        <div className="mt-6 max-w-xs">
          <GoogleSignIn />
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="mt-6 px-4 py-2 rounded-lg bg-mountie-blue text-white text-[15px] font-medium hover:bg-mountie-dark transition-colors"
        >
          Sign in
        </button>
      )}
    </div>
  );
}

// Keyed by user so a sign-out/sign-in in the same tab starts from a clean list.
function Family({ userId }: { userId: string }) {
  const [today] = useState(() => new Date());
  const [children, setChildren] = useState<Child[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing>({ kind: "none" });
  const [notice, setNotice] = useState<string | null>(null);
  const { membership, loading: roleLoading, error: roleError, reload: reloadRole } = useMembership();
  const isParent = membership?.role === "parent";
  const isStudent = membership?.role === "student";

  // A message the invite page left (photos that couldn't move): show it once.
  useEffect(() => {
    const message = sessionStorage.getItem(JOIN_NOTICE_KEY);
    if (!message) return;
    sessionStorage.removeItem(JOIN_NOTICE_KEY);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from session storage on mount
    setNotice(message);
  }, []);

  const load = useCallback(() => {
    let active = true;
    listChildren()
      .then((rows) => {
        if (active) {
          setChildren(rows);
          setLoadError(null);
          // No children yet (first sign-in): open the add form straight away.
          if (rows.length === 0) setEditing({ kind: "add" });
        }
      })
      .catch((err) => {
        if (active) setLoadError(childErrorMessage(err));
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => load(), [load, userId]);

  const onSaved = (saved: Child, message?: string) => {
    setChildren((list) => {
      const rows = list ?? [];
      return rows.some((c) => c.id === saved.id)
        ? rows.map((c) => (c.id === saved.id ? saved : c))
        : [...rows, saved];
    });
    setEditing({ kind: "none" });
    setNotice(message ?? null);
    // The header switcher's list (name, class, photo) follows the change.
    void refreshActiveChildren();
  };

  const onDeleted = (id: string) => {
    // Its unsaved plan and grade edits can never save now; drop them so nothing waits on them.
    forgetChildPlan(id);
    forgetChildGrades(id);
    setChildren((list) => (list ?? []).filter((c) => c.id !== id));
    setNotice(null);
    void refreshActiveChildren();
  };

  const count = children?.length ?? 0;

  return (
    <>
      <h1 className="text-3xl sm:text-4xl font-[family-name:var(--font-heading)] text-text">
        {isStudent ? "Your profile" : "Your family"}
      </h1>

      {notice && (
        <p role="status" className="mt-4 rounded-lg border border-border bg-warm-gray px-4 py-3 text-[15px] text-text">
          {notice}
        </p>
      )}

      {loadError || roleError ? (
        <div className="mt-6" role="alert">
          <p className="text-[15px] text-red-700">{loadError ?? "Couldn't load your family. Check your connection."}</p>
          <button
            type="button"
            onClick={() => {
              if (loadError) load();
              if (roleError) void reloadRole();
            }}
            className="mt-2 px-3 py-1.5 rounded-lg border border-border text-[15px] font-medium hover:bg-warm-gray"
          >
            Try again
          </button>
        </div>
      ) : children === null || roleLoading || !membership ? (
        <p className="mt-6 text-text-muted" aria-live="polite">
          Loading…
        </p>
      ) : (
        <>
          {count > 0 && (
            <ul className="mt-6 space-y-3">
              {children.map((child) =>
                editing.kind === "edit" && editing.id === child.id ? (
                  <li key={child.id}>
                    <ChildForm
                      today={today}
                      child={child}
                      onSaved={onSaved}
                      onCancel={() => setEditing({ kind: "none" })}
                    />
                  </li>
                ) : (
                  <ChildCard
                    key={child.id}
                    child={child}
                    today={today}
                    canEdit={isParent}
                    onEdit={() => {
                      setNotice(null);
                      setEditing({ kind: "edit", id: child.id });
                    }}
                    onDeleted={onDeleted}
                  />
                ),
              )}
            </ul>
          )}

          {isParent && (
            <div className="mt-6">
              {editing.kind === "add" ? (
                <ChildForm
                  today={today}
                  first={count === 0}
                  onSaved={onSaved}
                  onCancel={() => setEditing({ kind: "none" })}
                />
              ) : (
                count < MAX_CHILDREN && (
                  <button
                    type="button"
                    onClick={() => {
                      setNotice(null);
                      setEditing({ kind: "add" });
                    }}
                    className="px-4 py-2 rounded-lg bg-mountie-blue text-white text-[15px] font-medium hover:bg-mountie-dark transition-colors"
                  >
                    Add a child
                  </button>
                )
              )}
            </div>
          )}

          {isParent && <FamilyMembers membership={membership} kids={children} />}
          {isStudent && <UnlinkLogin childName={children[0]?.display_name ?? null} />}

          <section className="mt-10 border-t border-border pt-6" aria-labelledby="your-data-heading">
            <h2
              id="your-data-heading"
              className="text-2xl font-[family-name:var(--font-heading)] text-text"
            >
              Your data
            </h2>
            {/* The download button lives in DeleteAccount, so it shows once, open or closed. */}
            <DeleteAccount role={membership.role} childCount={count} />
          </section>
        </>
      )}
    </>
  );
}

function UnlinkLogin({ childName }: { childName: string | null }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirmId = useId();

  const unlink = async () => {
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
    <div className="mt-10">
      {confirming ? (
        <Confirm
          id={confirmId}
          text={`Unlink your login from ${childName ?? "this child"}'s profile? You'll lose access to it. The profile and its data stay with your family.`}
          action="Unlink"
          busyAction="Unlinking…"
          busy={busy}
          error={error}
          onConfirm={unlink}
          onCancel={() => {
            setConfirming(false);
            setError(null);
          }}
        />
      ) : (
        <button
          type="button"
          onClick={() => setConfirming(true)}
          className="px-3 py-1.5 rounded-lg border border-border text-[15px] font-medium text-text hover:bg-warm-gray"
        >
          Unlink my login
        </button>
      )}
    </div>
  );
}
