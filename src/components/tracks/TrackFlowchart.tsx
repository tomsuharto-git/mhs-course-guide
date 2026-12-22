"use client";

import Link from "next/link";
import { Track } from "@/data/types";
import { getCourseById } from "@/data/courses";
import { LevelNote } from "@/components/shared/Level";

const DEFAULT_GRADE_LABELS = ["Grade 9", "Grade 10", "Grade 11", "Grade 12"];


export function TrackFlowchart({ track }: { track: Track }) {
  if (track.rowGroups && track.rowGroups.length > 0) {
    return <PathwayTable track={track} />;
  }
  return <GradeGrid track={track} />;
}

// ─── Pathway Table (math-style: rows=pathways, cols=grades) ─────────────────

function PathwayTable({ track }: { track: Track }) {
  const maxRow = Math.max(...track.nodes.map((n) => n.row));
  const allRows = Array.from({ length: maxRow + 1 }, (_, i) => i);

  return (
    <div>
      {/* Desktop: HTML table with rowspan for pathway groups */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full border-collapse text-[15px]" style={{ tableLayout: 'fixed' }}>
          <thead>
            <tr className="border-b-2 border-text text-left">
              <th className="w-40 py-2 pr-4 font-normal text-text-muted">{track.rowGroupHeader || "Middle School"}</th>
              {track.columns.map((col) => (
                <th key={col} className="py-2 pr-4 font-normal text-text-muted">
                  {col}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {allRows.map((rowIdx) => {
              const rowNodes = track.nodes.filter((n) => n.row === rowIdx);
              const group = track.rowGroups?.find(
                (g) => g.startRow === rowIdx
              );
              const isFirstInGroup = !!group;
              const groupSpan = group
                ? group.endRow - group.startRow + 1
                : 0;

              const isGroupStart =
                isFirstInGroup && rowIdx > 0;

              return (
                <tr
                  key={rowIdx}
                  className={
                    isGroupStart
                      ? "border-t border-border"
                      : ""
                  }
                >
                  {isFirstInGroup && (
                    <td
                      rowSpan={groupSpan}
                      className="whitespace-pre-line py-3 pr-4 align-top font-semibold"
                    >
                        {group!.label}
                    </td>
                  )}
                  {track.columns.map((_, colIdx) => {
                    const cellNodes = rowNodes.filter(
                      (n) => n.col === colIdx
                    );
                    return (
                      <td
                        key={colIdx}
                        className="py-3 pr-4 align-top"
                      >
                        <div className="space-y-1.5">
                          {cellNodes.map((node) => (
                            <TrackNodeCard
                              key={`${node.courseId}-${node.row}-${node.col}`}
                              courseId={node.courseId}
                              label={node.label}
                            />
                          ))}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile: grouped sections */}
      <div className="md:hidden space-y-8">
        {track.rowGroups?.map((group) => {
          return (
            <div key={group.label}>
              <h2 className="whitespace-pre-line border-b-2 border-text pb-1.5 font-semibold tracking-normal">
                  {track.rowGroupHeader ? `${track.rowGroupHeader}: ` : ""}{group.label}
              </h2>
              <div className="divide-y divide-border">
                {Array.from(
                  { length: group.endRow - group.startRow + 1 },
                  (_, i) => group.startRow + i
                ).map((rowIdx) => {
                  const rowNodes = track.nodes.filter(
                    (n) => n.row === rowIdx
                  );
                  if (rowNodes.length === 0) return null;
                  return (
                    <div key={rowIdx} className="py-2">
                      {track.columns.map((colLabel, colIdx) => {
                        const cellNodes = rowNodes.filter(
                          (n) => n.col === colIdx
                        );
                        if (cellNodes.length === 0) return null;
                        return (
                          <div key={colIdx} className="grid grid-cols-[84px_1fr] gap-2 py-1">
                            <p className="text-[15px] text-text-muted">
                              {colLabel}
                            </p>
                            <div className="space-y-1.5 text-[15px]">
                              {cellNodes.map((node) => (
                                <TrackNodeCard
                                  key={`${node.courseId}-${node.row}-${node.col}-m`}
                                  courseId={node.courseId}
                                  label={node.label}
                                />
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      <TrackNote track={track} />
    </div>
  );
}

// ─── Grade Grid (default: rows=grades, cols=levels) ─────────────────────────

function GradeGrid({ track }: { track: Track }) {
  const rowCount = Math.max(...track.nodes.map((n) => n.row)) + 1;
  const gradeLabels = DEFAULT_GRADE_LABELS.slice(0, rowCount);
  const nodesByRow = Array.from({ length: rowCount }, (_, row) =>
    track.nodes.filter((n) => n.row === row)
  );

  return (
    <div>
      {/* Desktop: Grid layout */}
      <div className="hidden md:block">
        {/* Column headers */}
        <div
          className="grid gap-5 border-b-2 border-text pb-2"
          style={{
            gridTemplateColumns: `100px repeat(${track.columns.length}, 1fr)`,
          }}
        >
          <div />
          {track.columns.map((col) => (
            <div
              key={col}
              className="text-[15px] text-text-muted"
            >
              {col}
            </div>
          ))}
        </div>

        {/* Rows by grade */}
        {nodesByRow.map((nodes, rowIdx) => (
          <div
            key={rowIdx}
            className="grid items-start gap-5 border-b border-border py-3 text-[15px]"
            style={{
              gridTemplateColumns: `100px repeat(${track.columns.length}, 1fr)`,
            }}
          >
            <div className="font-semibold">
              {gradeLabels[rowIdx]}
            </div>
            {track.columns.map((_, colIdx) => {
              const colNodes = nodes.filter((n) => n.col === colIdx);
              return (
                <div key={colIdx} className="space-y-2">
                  {colNodes.map((node) => (
                    <TrackNodeCard
                      key={`${node.courseId}-${node.row}-${node.col}`}
                      courseId={node.courseId}
                      label={node.label}
                    />
                  ))}
                </div>
              );
            })}
          </div>
        ))}
      </div>

      {/* Mobile: Vertical stacked list */}
      <div className="md:hidden space-y-6">
        {nodesByRow.map((nodes, rowIdx) => (
          <div key={rowIdx}>
            <h3 className="mb-2 border-b-2 border-text pb-1.5 font-semibold">
              {gradeLabels[rowIdx]}
            </h3>
            <div className="space-y-2 text-[15px]">
              {nodes.map((node) => (
                <TrackNodeCard
                  key={`${node.courseId}-${node.row}-${node.col}-m`}
                  courseId={node.courseId}
                  label={node.label}
                />
              ))}
            </div>
          </div>
        ))}
      </div>

      <TrackNote track={track} />
    </div>
  );
}

// ─── Shared components ──────────────────────────────────────────────────────

function TrackNodeCard({
  courseId,
  label,
}: {
  courseId: string;
  label?: string;
}) {
  const course = getCourseById(courseId);

  // Course not in catalog (middle school courses, ICS variants)
  if (!course) return label ? <p className="leading-snug text-text-muted">{label}</p> : null;

  return (
    <p className="leading-snug">
      <Link href={`/courses/${courseId}`} className="hover:text-mountie-blue hover:underline underline-offset-4">
        {label || course.name}
      </Link>{" "}
      <LevelNote course={course} />
    </p>
  );
}

function TrackNote({ track }: { track: Track }) {
  return (
    <p className="mt-6 max-w-2xl text-[15px] leading-relaxed text-text-muted">
      {track.rowGroups && "Each row is one pathway, with the courses open in that grade. "}
      {track.edges.some((e) => e.label) && "Numbers are the grade average needed to move on. "}
      A course with no level beside it is Academic, or has the level in its name (H for Honors, HH for High Honors). Ask
      your counselor which pathway fits.
    </p>
  );
}
