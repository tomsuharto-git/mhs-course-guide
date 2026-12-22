import type { CoursePlan } from "@/lib/journey/plan-state";
import { calculateProgress, totalCredits } from "@/lib/journey/credit-calculator";
import { graduationRequirements, totalCreditsRequired } from "@/data/graduation-requirements";
import { CATALOG_LOOKUP, type CourseLookup } from "@/lib/journey/course-lookup";

/** Credits so far, by graduation requirement. Beside the planner's steps on a wide screen. */
export function GraduationProgress({ plan, lookup = CATALOG_LOOKUP }: { plan: CoursePlan; lookup?: CourseLookup }) {
  const progress = calculateProgress(plan, lookup, graduationRequirements);
  return (
    <section aria-label="Graduation progress">
      <p className="border-b-2 border-text pb-1.5 text-[15px]">
        <span className="font-semibold tabular-nums">{totalCredits(plan, lookup)}</span>
        <span className="text-text-muted"> of {totalCreditsRequired} credits</span>
      </p>
      <ul className="text-[13px] leading-snug">
        {progress.map((req) => (
          <li key={req.area} className="flex items-baseline justify-between gap-3 border-b border-border py-1.5">
            <span className={req.met ? "" : "text-text-muted"}>{req.area}</span>
            <span className={`shrink-0 tabular-nums ${req.met ? "font-medium text-green-800" : "text-text-muted"}`}>
              {req.met ? "Met" : `${req.earned} of ${req.required}`}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
