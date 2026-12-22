"use client";

import { useState } from "react";
import { CoursePlan } from "@/lib/journey/plan-state";
import { CATALOG_LOOKUP, CourseLookup } from "@/lib/journey/course-lookup";

const GRADE_LABELS: Record<number, string> = {
  9: 'Grade 9 (Freshman)',
  10: 'Grade 10 (Sophomore)',
  11: 'Grade 11 (Junior)',
  12: 'Grade 12 (Senior)',
};

function buildPlanText(plan: CoursePlan, lookup: CourseLookup): string {
  const lines = ['MHS 4-Year Course Plan', ''];
  for (const grade of [9, 10, 11, 12]) {
    const ids = plan[grade] ?? [];
    lines.push(GRADE_LABELS[grade]);
    if (ids.length === 0) {
      lines.push('  (none selected)');
    } else {
      for (const id of ids) {
        const course = lookup.get(id);
        if (course) {
          const suffix = course.duration === 'semester' ? ' (semester)' : '';
          lines.push(`  ${course.name}${suffix}`);
        }
      }
    }
    lines.push('');
  }
  return lines.join('\n');
}

/** Share and Print, for the top of Review. */
export function PlanActions({
  plan,
  onShareUrl,
  isEmpty,
  lookup = CATALOG_LOOKUP,
}: {
  lookup?: CourseLookup;
  plan: CoursePlan;
  onShareUrl: () => string;
  isEmpty: boolean;
}) {
  const [copied, setCopied] = useState(false);

  const handleShare = async () => {
    const url = onShareUrl();
    const text = buildPlanText(plan, lookup);
    const shareBody = text + 'View/edit: ' + url + '\n';

    // Try native share (mobile share sheet)
    if (navigator.share) {
      try {
        await navigator.share({ title: 'MHS Course Plan', text: shareBody });
        return;
      } catch {
        // User cancelled or share failed — fall through to clipboard
      }
    }

    // Clipboard fallback
    try {
      await navigator.clipboard.writeText(shareBody);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("Copy your plan:", shareBody);
    }
  };

  return (
    <div className="flex shrink-0 items-center gap-5 print:hidden">
      <button
        type="button"
        onClick={handleShare}
        disabled={isEmpty}
        className="rounded-md bg-mountie-blue px-5 py-2.5 font-semibold text-white hover:bg-mountie-dark disabled:cursor-not-allowed disabled:opacity-40"
      >
        {copied ? "Copied" : "Share"}
      </button>
      <button
        type="button"
        onClick={() => window.print()}
        disabled={isEmpty}
        className="py-2.5 font-semibold text-mountie-blue hover:underline disabled:cursor-not-allowed disabled:opacity-40"
      >
        Print
      </button>
    </div>
  );
}

/** Empties the plan on the second tap. The privacy policy names this button: keep the label. */
export function ClearAll({ onClearAll, isEmpty }: { onClearAll: () => void; isEmpty: boolean }) {
  const [confirmClear, setConfirmClear] = useState(false);

  const handleClear = () => {
    if (confirmClear) {
      onClearAll();
      setConfirmClear(false);
    } else {
      setConfirmClear(true);
      setTimeout(() => setConfirmClear(false), 3000);
    }
  };

  return (
    <button
      type="button"
      onClick={handleClear}
      disabled={isEmpty}
      className={`py-2 font-semibold hover:underline disabled:cursor-not-allowed disabled:opacity-40 ${
        confirmClear ? "text-red-700" : "text-mountie-blue"
      }`}
    >
      {confirmClear ? "Tap again to clear all" : "Clear all"}
    </button>
  );
}
