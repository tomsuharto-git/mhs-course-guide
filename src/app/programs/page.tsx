import { specialPrograms } from "@/data/programs";
import { ProgramTabs } from "@/components/programs/ProgramTabs";

export const metadata = {
  title: "Programs | MHS Course Guide",
};

const SECTIONS = [
  {
    id: "slc",
    title: "Small Learning Communities",
    description:
      "Interdisciplinary, multi-year, team-taught programs. Students enrolled in CGI or CSJ who wish to leave must consult their School Counselor to schedule an exit meeting with the SLC Lead Teacher.",
    filter: (p: (typeof specialPrograms)[number]) => p.type === "slc",
  },
  {
    id: "dual",
    title: "Dual Enrollment",
    description:
      "Earn college credits while enrolled at MHS through partnerships with Montclair State University, Essex County College, and Kean University.",
    filter: (p: (typeof specialPrograms)[number]) =>
      p.type === "dual-enrollment",
  },
  {
    id: "vocational",
    title: "Vocational & Shared-Time",
    description:
      "Career & Technical Education programs at Essex County Vocational Technical School.",
    filter: (p: (typeof specialPrograms)[number]) => p.type === "vocational",
  },
  {
    id: "experiential",
    title: "Internships & Research",
    description: "Real-world experience and hands-on research opportunities.",
    filter: (p: (typeof specialPrograms)[number]) =>
      p.type === "internship" || p.type === "research",
  },
] as const;

export default function ProgramsPage() {
  const sectionData = SECTIONS.map((s) => ({
    ...s,
    programs: specialPrograms.filter(s.filter),
  }));

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10 sm:py-14">
      <div className="mb-10">
        <h1 className="text-5xl leading-none font-[family-name:var(--font-heading)]">
          Special Programs
        </h1>
        <p className="mt-3 max-w-xl text-text-muted">
          MHS offers small learning communities, dual enrollment, internships,
          and research programs beyond the standard course catalog.
        </p>

        {/* Jump nav */}
        <nav className="mt-5 flex flex-wrap gap-x-5 gap-y-1">
          {sectionData.map((s) => (
            <a key={s.id} href={`#${s.id}`} className="py-1 text-[15px] font-semibold text-mountie-blue hover:underline">
              {s.title}
            </a>
          ))}
        </nav>
      </div>

      {sectionData.map((s) => (
        <div key={s.id}>
          <h2
            id={s.id}
            className="mb-2 mt-14 scroll-mt-20 text-3xl leading-none font-[family-name:var(--font-heading)]"
          >
            {s.title}
          </h2>
          <p className="mb-5 max-w-3xl text-text-muted">{s.description}</p>
          <div className="mb-14">
            <ProgramTabs programs={s.programs} />
          </div>
        </div>
      ))}
    </div>
  );
}
