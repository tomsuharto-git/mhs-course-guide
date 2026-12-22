"use client";

import { CoursePlan } from '@/lib/journey/plan-state';
import { totalCredits, creditsForGrade } from '@/lib/journey/credit-calculator';
import { CATALOG_LOOKUP, CourseLookup } from '@/lib/journey/course-lookup';
import { totalCreditsRequired } from '@/data/graduation-requirements';

interface CreditSummaryBarProps {
  plan: CoursePlan;
  lookup?: CourseLookup;
}

export function CreditSummaryBar({ plan, lookup = CATALOG_LOOKUP }: CreditSummaryBarProps) {
  const total = totalCredits(plan, lookup);
  if (total === 0) return null;

  const grades = [9, 10, 11, 12] as const;

  return (
    <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border pt-3 text-[13px] lg:hidden">
      <div className="flex flex-1 flex-wrap items-center gap-x-3">
        {grades.map((g) => {
          const cr = creditsForGrade(plan, g, lookup);
          return cr > 0 ? (
            <div key={g} className="flex items-center gap-1 text-text-muted">
              <span className="font-medium text-text">{g}th</span>
              <span className="tabular-nums">{cr} cr</span>
            </div>
          ) : null;
        })}
      </div>
      <div className="text-text font-medium tabular-nums">
        {total} of {totalCreditsRequired} credits
      </div>
    </div>
  );
}
