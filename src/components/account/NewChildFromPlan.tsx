"use client";

import { useMemo, useState } from 'react';
import type { Child } from '@/lib/accounts/children';
import { childErrorMessage } from '@/lib/accounts/children';
import {
  createChildFromPlan,
  CoursesNotSavedError,
  forgetPartialImport,
  importCounts,
  partialImport,
  partialImportKey,
  PlanTooLargeError,
  rememberPartialImport,
} from '@/lib/accounts/import-plan';
import { classifySaveError, SAVE_MESSAGES } from '@/lib/accounts/enrollments';
import type { CoursePlan } from '@/lib/journey/plan-state';
import { ChildForm } from './ChildForm';

// The name + class step that saves a plan (this device's, or a share link's) as a new child.
// Account code: reached only from the dynamically loaded signed-in planner.

const errorMessage = (err: unknown) =>
  err instanceof PlanTooLargeError ? err.message : childErrorMessage(err);

const STILL_OFFLINE = "Still couldn't save. Check your connection.";
/** SAVE_MESSAGES.generic says to reload the plan; here there is no plan on screen yet. */
export const IMPORT_REFUSED = "Couldn't save these courses to the new profile.";

export function NewChildFromPlan({
  userId,
  plan,
  onCreated,
  onCancel,
  title = 'Add as a new child',
}: {
  /** The signed-in parent: a half-finished import is remembered per user and plan. */
  userId: string;
  plan: CoursePlan;
  /** The child and all its courses are saved. */
  onCreated: (child: Child) => void | Promise<void>;
  onCancel: () => void;
  title?: string;
}) {
  const today = useMemo(() => new Date(), []);
  const { courses, skipped } = useMemo(() => importCounts(plan), [plan]);
  const partialKey = partialImportKey(userId, plan);
  // The child exists but its courses didn't save: from this visit, or one closed earlier
  // (so reopening offers Try again for that child rather than making a second one).
  const [partial, setPartial] = useState<CoursesNotSavedError | null>(() => partialImport(partialKey));
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);

  const create = async (input: { displayName: string; classOf: number }) => {
    try {
      return await createChildFromPlan({ ...input, plan });
    } catch (err) {
      if (err instanceof CoursesNotSavedError) {
        rememberPartialImport(partialKey, err);
        setPartial(err);
      }
      throw err;
    }
  };

  const retry = async () => {
    if (!partial) return;
    setRetrying(true);
    setRetryError(null);
    try {
      await partial.retry();
    } catch (err) {
      const { permanent, message } = classifySaveError(err);
      // The child is gone (or out of reach): no duplicate to guard against any more.
      if (message === SAVE_MESSAGES.childGone || message === SAVE_MESSAGES.noAccess) {
        forgetPartialImport(partialKey);
      }
      // TODO(ui): a permanently refused partial import keeps offering Try again. Offer
      // "Start fresh" (forget it, and keep or remove the child) so the parent isn't stuck.
      setRetryError(!permanent ? STILL_OFFLINE : message === SAVE_MESSAGES.generic ? IMPORT_REFUSED : message);
      setRetrying(false);
      return;
    }
    forgetPartialImport(partialKey);
    await onCreated(partial.child);
  };

  if (partial) {
    return (
      <div role="alert" className="bg-white border border-border rounded-lg p-5 sm:p-6">
        <p className="text-[15px] text-red-700">{partial.message}</p>
        {retryError && <p className="mt-2 text-[15px] text-red-700">{retryError}</p>}
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={() => void retry()}
            disabled={retrying}
            className="px-4 py-2 rounded-lg bg-mountie-blue text-white text-[15px] font-medium hover:bg-mountie-dark disabled:opacity-60 transition-colors"
          >
            {retrying ? 'Saving…' : 'Try again'}
          </button>
          <button
            type="button"
            onClick={onCancel}
            disabled={retrying}
            className="px-4 py-2 rounded-lg text-[15px] font-medium text-text-muted hover:bg-warm-gray"
          >
            Close
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <p className="mb-2 text-[15px] text-text-muted">
        {courses === 1 ? '1 course comes along.' : `${courses} courses come along.`}
        {skipped > 0 &&
          (skipped === 1
            ? " 1 course isn't in the current catalog and will be left out."
            : ` ${skipped} courses aren't in the current catalog and will be left out.`)}
      </p>
      <ChildForm
        today={today}
        title={title}
        withPhoto={false}
        create={create}
        errorMessage={errorMessage}
        onSaved={(child) => void onCreated(child)}
        onCancel={onCancel}
      />
    </div>
  );
}
