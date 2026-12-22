import { notFound } from "next/navigation";
import Link from "next/link";
import { allCourses, getCourseById, isCatalogCourse } from "@/data/courses";
import { DEPARTMENT_META, type Course } from "@/data/types";
import { creditsText, gradesText, LEVEL_LABELS, LevelNote } from "@/components/shared/Level";
import { DeptDot } from "@/components/shared/DeptDot";
import { needsOf } from "@/lib/journey/prerequisites";
import { getTrackForCourse } from "@/lib/track-utils";

export function generateStaticParams() {
  return allCourses.map((c) => ({ id: c.id }));
}

export function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  return params.then(({ id }) => {
    const course = getCourseById(id);
    return {
      title: course
        ? `${course.name} | MHS Course Guide`
        : "Course Not Found",
    };
  });
}

export default async function CourseDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const course = getCourseById(id);
  if (!course || !isCatalogCourse(id)) return notFound();

  const track = getTrackForCourse(course.id);
  // Groups that must all be met, any one course in each.
  const needs = needsOf(course).map((group) => group.map((pid) => getCourseById(pid)!));
  const textPrereqs = course.prerequisites.filter((p) => !getCourseById(p));
  const leadsTo = allCourses.filter((c) => needsOf(c).some((group) => group.includes(course.id)));

  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6 sm:py-14">
      <Link
        href={track ? `/tracks/${track.id}` : `/courses?dept=${course.department}`}
        className="inline-flex items-center gap-2.5 text-[15px] font-semibold text-mountie-blue hover:underline"
      >
        <DeptDot department={course.department} />
        {DEPARTMENT_META[course.department].label}
      </Link>

      <h1 className="mt-4 font-[family-name:var(--font-heading)] text-5xl leading-none">{course.name}</h1>
      <p className="mt-3 text-text-muted">
        {LEVEL_LABELS[course.level]} level. {gradesText(course.grades)}. {creditsText(course.credits, course.duration)}. Course{" "}
        {course.code}.{course.contractHonors && " Honors by contract."}
      </p>
      {/* A plain link, not next/link: the planner reads ?add= once, as it loads. */}
      <a
        href={`/planner?add=${course.id}`}
        className="mt-6 inline-block rounded-md bg-mountie-blue px-5 py-2.5 font-semibold text-white hover:bg-mountie-dark"
      >
        Add to plan
      </a>

      <p className="mt-9 leading-relaxed">{course.description}</p>

      {(needs.length > 0 || textPrereqs.length > 0 || course.prerequisiteNote || course.notes) && (
        <Part title="Before this course">
          {(needs.length > 0 || textPrereqs.length > 0) && (
            <ul className="border-t border-border">
              {needs.map((group) => (
                <li key={group.map((c) => c.id).join()} className="border-b border-border py-2.5">
                  {group.map((c, i) => (
                    <span key={c.id}>
                      {i > 0 && (i === group.length - 1 ? " or " : ", ")}
                      <CourseLink course={c} />
                    </span>
                  ))}
                </li>
              ))}
              {textPrereqs.map((t) => (
                <li key={t} className="border-b border-border py-2.5">
                  {t}
                </li>
              ))}
            </ul>
          )}
          {needs.length > 1 && <p className="mt-2 text-[15px] text-text-muted">One from each line.</p>}
          {course.prerequisiteNote && needs.length === 0 && <p className="mt-3 leading-relaxed">{course.prerequisiteNote}</p>}
          {course.notes && <p className="mt-3 leading-relaxed">{course.notes}</p>}
        </Part>
      )}

      {leadsTo.length > 0 && (
        <Part title="Where it leads">
          <ul className="border-t border-border">
            {leadsTo.map((c) => (
              <li key={c.id} className="border-b border-border py-2.5">
                <CourseLink course={c} /> <LevelNote course={c} />
              </li>
            ))}
          </ul>
          {track && (
            <Link href={`/tracks/${track.id}`} className="mt-3 inline-block py-1 text-[15px] font-semibold text-mountie-blue hover:underline">
              See every {track.name} pathway
            </Link>
          )}
        </Part>
      )}

      {course.fulfills.length > 0 && (
        <Part title="Counts toward">
          <p>
            {course.fulfills.join(", ")}.{" "}
            <Link href="/requirements" className="font-semibold text-mountie-blue hover:underline">
              Graduation requirements
            </Link>
          </p>
        </Part>
      )}
    </div>
  );
}

function Part({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="mb-3 font-[family-name:var(--font-heading)] text-3xl leading-none">{title}</h2>
      {children}
    </section>
  );
}

function CourseLink({ course }: { course: Course }) {
  return (
    <Link href={`/courses/${course.id}`} className="font-semibold text-mountie-blue hover:underline">
      {course.name}
    </Link>
  );
}
