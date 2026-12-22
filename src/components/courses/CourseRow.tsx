import Link from "next/link";
import type { Course } from "@/data/types";
import { DeptDot } from "@/components/shared/DeptDot";
import { creditsText, gradesText, LevelNote } from "@/components/shared/Level";

/** One course in the catalog list. */
export function CourseRow({ course }: { course: Course }) {
  return (
    <Link href={`/courses/${course.id}`} className="group flex items-start gap-3 border-b border-border py-3.5">
      <DeptDot department={course.department} className="mt-2" />
      <div className="grid min-w-0 flex-1 gap-x-10 gap-y-1 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div>
          <h2 className="font-semibold leading-snug tracking-normal">
            <span className="group-hover:text-mountie-blue group-hover:underline underline-offset-4">{course.name}</span>{" "}
            <span className="font-normal">
              <LevelNote course={course} />
            </span>
          </h2>
          <p className="mt-0.5 text-[13px] text-text-muted">
            {course.code}. {gradesText(course.grades)}. {creditsText(course.credits, course.duration)}.
            {course.contractHonors && " Honors by contract."}
          </p>
        </div>
        <p className="line-clamp-2 text-[15px] leading-snug text-text-muted">{course.description}</p>
      </div>
    </Link>
  );
}
