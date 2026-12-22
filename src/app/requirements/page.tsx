import Link from "next/link";
import {
  graduationRequirements,
  totalCreditsRequired,
  gpaTable,
  promotionRequirements,
} from "@/data/graduation-requirements";

export const metadata = {
  title: "Graduation Requirements | MHS Course Guide",
};

export default function RequirementsPage() {
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10 sm:py-14">
      <div className="mb-10">
        <h1 className="text-5xl leading-none font-[family-name:var(--font-heading)]">
          Graduation Requirements
        </h1>
        <p className="mt-3 max-w-xl text-text-muted">
          New Jersey requires 120 credits; MHS requires{" "}
          <strong className="text-text">{totalCreditsRequired} credits</strong> per Board Policy 5460.
        </p>
      </div>

      {/* Requirements table */}
      <div className="mb-14">
        <table className="w-full text-[15px]">
          <thead>
            <tr className="border-b-2 border-text text-text-muted">
              <th className="text-left py-2.5 pr-4 font-normal">
                Subject Area
              </th>
              <th className="text-left py-2.5 pr-4 font-normal w-24">
                Credits
              </th>
              <th className="text-left py-2.5 pr-4 font-normal hidden sm:table-cell">
                Notes
              </th>
            </tr>
          </thead>
          <tbody>
            {graduationRequirements.map((req) => (
              <tr
                key={req.area}
                className="border-b border-border"
              >
                <td className="py-2.5 pr-4 font-normal">
                  {req.area}
                  {/* Notes have their own column from sm up. */}
                  <span className="block sm:hidden mt-0.5 text-[13px] font-normal text-text-muted">{req.notes}</span>
                </td>
                <td className="text-left py-2.5 pr-4 tabular-nums">
                  {req.credits}
                  {req.perYear && <span className="block text-[13px] text-text-muted">per year</span>}
                </td>
                <td className="py-2.5 pr-4 text-text-muted hidden sm:table-cell">
                  {req.notes}
                </td>
              </tr>
            ))}
            <tr className="font-semibold">
              <td className="py-3 pr-4 text-base">Total Required</td>
              <td className="text-left py-3 pr-4 tabular-nums text-lg">
                {totalCreditsRequired}
              </td>
              <td className="py-3 pr-4 hidden sm:table-cell" />
            </tr>
          </tbody>
        </table>
      </div>

      {/* Promotion credits */}
      <h2 className="mb-4 mt-14 text-3xl leading-none font-[family-name:var(--font-heading)]">
        Credit Requirements for Promotion
      </h2>
      <div className="mb-14">
        <table className="w-full text-[15px]">
          <thead>
            <tr className="border-b-2 border-text text-text-muted">
              <th className="text-left py-2.5 pr-4 font-normal">
                Grade Level
              </th>
              <th className="text-left py-2.5 pr-4 font-medium w-32">
                Credits Needed
              </th>
            </tr>
          </thead>
          <tbody>
            {promotionRequirements.map((req) => (
              <tr
                key={req.grade}
                className="border-b border-border"
              >
                <td className="py-2.5 pr-4">{req.grade}</td>
                <td className="text-left py-2.5 pr-4 tabular-nums">
                  {req.credits}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* GPA table */}
      <h2 className="mb-4 mt-14 text-3xl leading-none font-[family-name:var(--font-heading)]">
        Quality Point Index (GPA)
      </h2>
      <p className="text-[15px] text-text-muted mb-4">
        GPA is computed at the end of 11th grade and again at the end of 12th
        grade. Higher course levels earn more quality points.
      </p>
      <div className="mb-14">
        <table className="w-full text-[15px]">
          <thead>
            <tr className="border-b-2 border-text text-text-muted">
              <th className="text-left py-2.5 pr-4 font-medium w-20">
                Grade
              </th>
              <th className="text-left py-2.5 pr-4 font-normal">
                AP / High Honors
              </th>
              <th className="text-left py-2.5 pr-4 font-normal">Honors</th>
              <th className="text-left py-2.5 pr-4 font-normal">Academic</th>
            </tr>
          </thead>
          <tbody>
            {gpaTable.rows.map((row) => (
              <tr
                key={row.grade}
                className="border-b border-border"
              >
                <td className="text-left py-2.5 pr-4 font-semibold">
                  {row.grade}
                </td>
                <td className="text-left py-2.5 pr-4 tabular-nums">
                  {row.hh}
                </td>
                <td className="text-left py-2.5 pr-4 tabular-nums">{row.h}</td>
                <td className="text-left py-2.5 pr-4 tabular-nums">{row.a}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Contracting for Honors */}
      <h2 className="mb-4 mt-14 text-3xl leading-none font-[family-name:var(--font-heading)]">
        Contracting for Honors
      </h2>
      <div className="mb-10 max-w-3xl leading-relaxed">
        <p>
          In certain courses not offered at the honors level, students may
          contract for a higher level within the first two weeks of the course.
          The contract must be signed by the student, parent, and teacher. Once
          submitted, no changes are allowed. The course will appear as
          &ldquo;Honors&rdquo; on the report card and earn honors-level quality
          points.
        </p>
      </div>

      <Link href="/courses" className="py-2 font-semibold text-mountie-blue hover:underline">
        Browse all courses
      </Link>
    </div>
  );
}
