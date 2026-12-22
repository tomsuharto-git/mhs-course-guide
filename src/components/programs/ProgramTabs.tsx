"use client";

import { useState } from "react";
import type { SpecialProgram } from "@/data/programs";

function ProgramContent({ program }: { program: SpecialProgram }) {
  const gradeLabel =
    program.grades.length === 1
      ? `Grade ${program.grades[0]}`
      : program.grades.length === 4
        ? "Grades 9\u201312"
        : `Grades ${program.grades[0]}\u2013${program.grades[program.grades.length - 1]}`;

  return (
    <div className="space-y-4">
      <p className="text-text-muted">
        {gradeLabel}
        {program.credits && `, ${program.credits} credits a year`}
        {program.creditsNote && `. ${program.creditsNote}`}
      </p>

      {program.prerequisite && (
        <p className="text-[15px] text-text-muted">
          <span className="font-semibold">Prerequisite:</span>{" "}
          {program.prerequisite}
        </p>
      )}

      <p className="leading-relaxed">
        {program.description}
      </p>

      {program.highlights && program.highlights.length > 0 && (
        <ul className="text-[15px] text-text-muted space-y-1.5">
          {program.highlights.map((h, i) => (
            <li key={i} className="flex gap-2">
              <span aria-hidden="true">&#8226;</span>
              <span>{h}</span>
            </li>
          ))}
        </ul>
      )}

      {program.fulfills && program.fulfills.length > 0 && (
        <p className="text-[15px] text-text-muted">
          <span className="font-semibold">Counts toward:</span> {program.fulfills.join(", ")}
        </p>
      )}

      {program.contact && (
        <p className="text-[15px] text-text-muted">
          <span className="font-semibold">Contact:</span> {program.contact}
        </p>
      )}
    </div>
  );
}

export function ProgramTabs({ programs }: { programs: SpecialProgram[] }) {
  const [activeId, setActiveId] = useState(programs[0]?.id ?? "");
  const active = programs.find((p) => p.id === activeId) ?? programs[0];

  return (
    <div>
      {programs.length > 1 && (
        <div className="flex flex-wrap gap-x-6 border-b border-border" role="tablist">
          {programs.map((p) => (
            <button
              key={p.id}
              type="button"
              role="tab"
              aria-selected={p.id === active.id}
              onClick={() => setActiveId(p.id)}
              className={`-mb-px border-b-2 py-2.5 font-semibold ${
                p.id === active.id ? "border-text text-text" : "border-transparent text-mountie-blue hover:underline"
              }`}
            >
              {p.shortName}
            </button>
          ))}
        </div>
      )}
      <div className="max-w-3xl pt-5" role={programs.length > 1 ? "tabpanel" : undefined}>
        <h3 className="mb-2 text-lg font-semibold">{active.name}</h3>
        <ProgramContent program={active} />
      </div>
    </div>
  );
}
