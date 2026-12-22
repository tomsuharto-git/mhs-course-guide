"use client";

import { useState } from 'react';
import type { Child } from '@/lib/accounts/children';
import { deviceOfferKey } from '@/lib/accounts/import-plan';
import { isPlanEmpty } from '@/lib/journey/share-link';
import { loadPlan, type CoursePlan } from '@/lib/journey/plan-state';
import { NewChildFromPlan } from './NewChildFromPlan';

// Signed in on /planner, with a plan saved on this device: offer to bring it in as a new
// child. Reads the device plan only; it never changes or clears it. Account code: loaded
// only by the signed-in planner.

const MAX_CHILDREN = 6;

function dismissed(key: string): boolean {
  try {
    return localStorage.getItem(key) !== null;
  } catch {
    return false;
  }
}

function remember(key: string): void {
  try {
    localStorage.setItem(key, '1');
  } catch {
    // Storage refused: the offer comes back next visit. Nothing is lost.
  }
}

// TODO(ui): the device plan is read once on mount; a plan made on this page while signed
// in with no children only gets the offer after a reload.
export function DevicePlanOffer({
  userId,
  childCount,
  onCreated,
  onClosed,
}: {
  userId: string;
  childCount: number;
  /** The new child and its courses are saved. */
  onCreated: (child: Child) => void | Promise<void>;
  /** The step closed without finishing (a child may exist whose courses didn't save). */
  onClosed: () => void;
}) {
  // Read once, on the client: this component only loads in the browser (ssr: false).
  const [plan] = useState<CoursePlan>(() => loadPlan());
  const [hidden, setHidden] = useState(false);
  const [adding, setAdding] = useState(false);

  if (hidden || isPlanEmpty(plan)) return null;
  const key = deviceOfferKey(userId, plan);
  if (dismissed(key)) return null;

  const notNow = () => {
    remember(key);
    setHidden(true);
  };

  if (adding) {
    return (
      <div className="mb-5">
        <NewChildFromPlan
          userId={userId}
          plan={plan}
          title="Add the plan on this device as a child"
          onCreated={async (child) => {
            // Offered once per plan: it's in the account now.
            remember(key);
            setHidden(true);
            await onCreated(child);
          }}
          onCancel={() => {
            setAdding(false);
            onClosed();
          }}
        />
      </div>
    );
  }

  const full = childCount >= MAX_CHILDREN;
  return (
    <div
      role="region"
      aria-label="Plan on this device"
      className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 rounded-lg border border-mountie-blue/30 bg-mountie-blue/5"
    >
      <p className="text-[15px] text-text">
        Add the plan on this device as a child?
        {full && <span className="block text-text-muted">Your family already has 6 children.</span>}
      </p>
      <div className="ml-auto flex gap-2">
        {!full && (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="px-3 py-1.5 rounded-lg text-[15px] font-medium bg-mountie-blue text-white hover:bg-mountie-dark transition-colors"
          >
            Add as a new child
          </button>
        )}
        <button
          type="button"
          onClick={notNow}
          className="px-3 py-1.5 rounded-lg text-[15px] border border-border bg-white text-text hover:border-mountie-blue hover:text-mountie-blue transition-colors"
        >
          Not now
        </button>
      </div>
    </div>
  );
}
