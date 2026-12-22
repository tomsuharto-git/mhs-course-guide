import { notFound } from "next/navigation";
import Link from "next/link";
import { allTracks, getTrackById } from "@/data/tracks";
import { DEPARTMENT_META, Department } from "@/data/types";
import { TrackFlowchart } from "@/components/tracks/TrackFlowchart";
import { DeptDot } from "@/components/shared/DeptDot";
import { graduationRequirements } from "@/data/graduation-requirements";

const DEPT_TO_REQ_AREAS: Record<Department, string[]> = {
  english: ["English Language Arts"],
  math: ["Mathematics"],
  science: ["Science"],
  "social-studies": ["Social Studies"],
  "world-languages": ["World Languages"],
  "visual-performing-arts": ["Visual & Performing Arts"],
  "health-pe": ["Health & Physical Education"],
  "career-technical": ["21st Century Life & Careers / CTE"],
  "special-education": [],
  custom: [],
};

export function generateStaticParams() {
  return allTracks.map((t) => ({ id: t.id }));
}

export function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  return params.then(({ id }) => {
    const track = getTrackById(id);
    return {
      title: track
        ? `${track.name} Track | MHS Course Guide`
        : "Track Not Found",
    };
  });
}

export default async function TrackDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const track = getTrackById(id);
  if (!track) return notFound();

  const deptMeta = DEPARTMENT_META[track.department];
  const reqAreas = DEPT_TO_REQ_AREAS[track.department];
  const deptReqs = graduationRequirements.filter((r) =>
    reqAreas.includes(r.area)
  );

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-14">
      <Link href="/tracks" className="text-[15px] font-semibold text-mountie-blue hover:underline">
        All tracks
      </Link>
      <h1 className="mt-4 flex items-center gap-4 font-[family-name:var(--font-heading)] text-5xl leading-none">
        <DeptDot department={track.department} className="!h-3.5 !w-3.5" />
        {track.name}
      </h1>
      <p className="mb-9 mt-3 max-w-3xl leading-relaxed text-text-muted">{track.description}</p>

      <TrackFlowchart track={track} />

      {/* ── Department overview ── */}
      {deptMeta.overview && (
        <div className="mt-12">
          <h2 className="mb-3 font-[family-name:var(--font-heading)] text-3xl leading-none">
            The department
          </h2>
          <p className="max-w-3xl leading-relaxed">
            {deptMeta.overview}
          </p>
        </div>
      )}

      {/* ── Graduation requirements — reference, not navigation ── */}
      {deptReqs.length > 0 && (
        <div className="mt-12">
          <h2 className="mb-3 font-[family-name:var(--font-heading)] text-3xl leading-none">
            To graduate
          </h2>
          <div className="space-y-1.5">
            {deptReqs.map((req) => (
              <div key={req.area} className="flex items-baseline justify-between gap-4">
                <div>
                  <span className="text-[15px] font-medium text-text">{req.area}</span>
                  <span className="text-[13px] text-text-muted ml-2">{req.notes}</span>
                </div>
                <span className="whitespace-nowrap font-semibold tabular-nums">
                  {req.credits} credits{req.perYear && " a year"}
                </span>
              </div>
            ))}
          </div>
          <p className="text-[13px] text-text-muted mt-3">
            MHS requires 122 total credits for graduation.{" "}
            <Link href="/requirements" className="text-mountie-blue hover:underline">
              See all requirements
            </Link>
          </p>
        </div>
      )}
    </div>
  );
}
