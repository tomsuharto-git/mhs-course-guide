"use client";

import { useMemo, useState } from 'react';
import type { Child } from '@/lib/accounts/children';
import { childErrorMessage } from '@/lib/accounts/children';
import {
  createChildFromPlan,
  CoursesNotSavedError,
  importCounts,
  PlanTooLargeError,
} from '@/lib/accounts/import-plan';
import type { CoursePlan } from '@/lib/journey/plan-state';
import { ChildForm } from './ChildForm';

// The name + class step that saves a plan (this device's, or a share link's) as a new child.
// Account code: reached only from the dynamically loaded signed-in planner.

const errorMessage = (err: unknown) =>
  err instanceof PlanTooLargeError ? err.message : childErrorMessage(err);

export function NewChildFromPlan({
  plan,
  onCreated,
  onCancel,
  title = 'Add as a new child',
}: {
  plan: CoursePlan;
  /** The child and all its courses are saved. */
  onCreated: (child: Child) => void | Promise<void>;
  onCancel: () => void;
  title?: string;
}) {
  const today = useMemo(() => new Date(), []);
  const { courses, skipped } = useMemo(() => importCounts(plan), [plan]);
  // The child exists but its courses didn't save.
  const [partial, setPartial] = useState<CoursesNotSavedError | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [retryFailed, setRetryFailed] = useState(false);

  const create = async (input: { displayName: string; classOf: number }) => {
    try {
      return await createChildFromPlan({ ...input, plan });
    } catch (err) {
      if (err instanceof CoursesNotSavedError) setPartial(err);
      throw err;
    }
  };

  const retry = async () => {
    if (!partial) return;
    setRetrying(true);
    setRetryFailed(false);
    try {
      await partial.retry();
    } catch {
      setRetryFailed(true);
      setRetrying(false);
      return;
    }
    await onCreated(partial.child);
  };

  if (partial) {
    return (
      <div role="alert" className="bg-white border border-border rounded-xl p-5 sm:p-6">
        <p className="text-sm text-red-700">{partial.message}</p>
        {retryFailed && <p className="mt-2 text-sm text-red-700">Still couldn&apos;t save. Check your connection.</p>}
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={() => void retry()}
            disabled={retrying}
            className="px-4 py-2 rounded-lg bg-mountie-blue text-white text-sm font-medium hover:bg-mountie-dark disabled:opacity-60 transition-colors"
          >
            {retrying ? 'Saving…' : 'Try again'}
          </button>
          <button
            type="button"
            onClick={onCancel}
            disabled={retrying}
            className="px-4 py-2 rounded-lg text-sm font-medium text-text-muted hover:bg-warm-gray"
          >
            Close
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <p className="mb-2 text-sm text-text-muted">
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
