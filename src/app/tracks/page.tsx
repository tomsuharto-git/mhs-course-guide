import Link from "next/link";
import { allTracks } from "@/data/tracks";
import { DeptDot } from "@/components/shared/DeptDot";

export const metadata = {
  title: "Course Tracks | MHS Course Guide",
};

export default function TracksPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
      <h1 className="font-[family-name:var(--font-heading)] text-5xl leading-none">Course tracks</h1>
      <p className="mt-3 max-w-xl text-text-muted">Which course follows which, from 9th grade to 12th.</p>

      <ul className="mt-9 grid border-t border-border sm:grid-cols-2 sm:gap-x-10 lg:grid-cols-3">
        {allTracks.map((track) => (
          <li key={track.id}>
            <Link href={`/tracks/${track.id}`} className="group flex items-center gap-3 border-b border-border py-3.5 text-[17px] font-medium">
              <DeptDot department={track.department} />
              <span className="group-hover:text-mountie-blue group-hover:underline underline-offset-4">{track.name}</span>
              <span className="ml-auto text-sm font-normal text-text-muted">{new Set(track.nodes.map((n) => n.courseId)).size} courses</span>
            </Link>
          </li>
        ))}
      </ul>

      <p className="mt-10 max-w-2xl text-[15px] leading-relaxed text-text-muted">
        These are recommended pathways. Choose courses with your school counselor and current teacher. Course overrides may
        be available: see{" "}
        <Link href="/details" className="font-semibold text-mountie-blue hover:underline">
          Selection &amp; Scheduling
        </Link>
        .
      </p>
    </div>
  );
}
