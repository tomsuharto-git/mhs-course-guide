import Link from "next/link";
import { DEPARTMENT_META, type Department } from "@/data/types";
import { DeptDot } from "@/components/shared/DeptDot";
import { allCourses, getCourseById } from "@/data/courses";
import { allTracks } from "@/data/tracks";
import { mathEntryPoints } from "@/data/wizard/math-pathways";

/** Departments that have a dedicated track page */
const DEPTS_WITH_TRACKS = new Set(allTracks.map((t) => t.department));

function deptHref(dept: Department): string {
  return DEPTS_WITH_TRACKS.has(dept) ? `/tracks/${dept}` : `/courses?dept=${dept}`;
}

const DEPARTMENTS: Department[] = [
  "english", "math", "science", "social-studies", "world-languages", "health-pe",
  "visual-performing-arts", "career-technical", "special-education",
];

/** The pathway shown in the banner: Geometry Honors to Calculus Honors. */
const EXAMPLE = { 9: "geom-h", 10: "alg-2-h", 11: "precalc-h", 12: "calc-h" };
const NUMBERS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const mathPathways = mathEntryPoints.flatMap((e) => e.pathways).length;

export default function HomePage() {
  return (
    <div>
      <section className="bg-mountie-blue text-white">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-10 sm:px-6 lg:grid-cols-[1.05fr_0.95fr] lg:gap-[72px] lg:py-[76px]">
          <div>
            <h1 className="font-[family-name:var(--font-heading)] text-6xl leading-[0.9] sm:text-8xl lg:text-[104px]">
              The Unofficial
              <br />
              Course Guide
              <br />
              2026–27
            </h1>
            <p className="mt-6 max-w-[430px] text-[17px] leading-relaxed sm:text-lg">
              Plan all four years at Montclair High School. Pick a pathway in each subject and see what&apos;s left to
              graduate.
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-3">
              <Link href="/planner" className="rounded-md bg-white px-5 py-3 font-semibold text-mountie-blue hover:bg-warm-gray">
                Plan four years
              </Link>
              <Link href="/courses" className="py-2 font-semibold underline underline-offset-4">
                Browse all {allCourses.length} courses
              </Link>
            </div>
          </div>

          <div className="lg:pt-1">
            <ol className="border-b border-white/25">
              {([9, 10, 11, 12] as const).map((grade) => (
                <li key={grade} className="grid grid-cols-[52px_1fr] items-center border-t border-white/25 py-2.5 text-xl font-medium sm:grid-cols-[64px_1fr] sm:py-3.5 sm:text-[23px]">
                  <span className="font-[family-name:var(--font-heading)] text-[32px] font-normal leading-none sm:text-[42px]">
                    <span className="sr-only">Grade </span>
                    {grade}
                  </span>
                  {getCourseById(EXAMPLE[grade])!.name}
                </li>
              ))}
            </ol>
            <p className="mt-3.5 text-[15px] text-white/80">
              One math pathway, grade by grade.{" "}
              <Link href="/tracks/math" className="font-semibold text-white underline underline-offset-4">
                See all {NUMBERS[mathPathways] ?? mathPathways}
              </Link>
            </p>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-14">
        <h2 className="font-[family-name:var(--font-heading)] text-3xl leading-none">Departments</h2>
        <ul className="mt-5 grid border-t border-border sm:grid-cols-2 sm:gap-x-10 lg:grid-cols-3">
          {DEPARTMENTS.map((dept) => (
            <li key={dept}>
              <Link href={deptHref(dept)} className="group flex items-center gap-3 border-b border-border py-3.5 text-[17px] font-medium">
                <DeptDot department={dept} />
                <span className="group-hover:text-mountie-blue group-hover:underline underline-offset-4">{DEPARTMENT_META[dept].label}</span>
                <span className="ml-auto text-sm font-normal text-text-muted">
                  {allCourses.filter((c) => c.department === dept).length} courses
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
