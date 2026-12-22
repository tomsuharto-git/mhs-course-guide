"use client";

import { useState } from "react";
import { isCatalogCourse } from "@/data/courses";
import { isUnlisted } from "@/data/courses/unlisted";
import type { Course } from "@/data/types";
import { creditsText, LevelNote } from "@/components/shared/Level";

export function CoursePickerItem({
  course,
  onAdd,
  prerequisiteNote,
}: {
  course: Course;
  onAdd: () => void;
  prerequisiteNote?: string;
}) {
  const [justAdded, setJustAdded] = useState(false);

  const handleAdd = () => {
    onAdd();
    setJustAdded(true);
  };

  // After the brief flash, this item will be removed from the list
  // (filtered out as already selected), so no need to reset state

  return (
    <div className="flex items-center gap-3 rounded-md px-3 py-2 text-[15px] leading-snug hover:bg-warm-gray">
      <div className="min-w-0 flex-1">
        <p>
          {course.name} <LevelNote course={course} />
        </p>
        <p className="text-[13px] text-text-muted">
          {isCatalogCourse(course.id) && `${course.code}, `}
          {isUnlisted(course.id) && "Not in the Program of Studies, "}
          {creditsText(course.credits, course.duration)}
        </p>
        {prerequisiteNote && <p className="mt-0.5 text-[13px] text-text-muted">{prerequisiteNote}</p>}
      </div>
      <button
        type="button"
        onClick={handleAdd}
        disabled={justAdded}
        className={`shrink-0 px-2 py-2 font-semibold ${justAdded ? "text-green-800" : "text-mountie-blue hover:underline"}`}
      >
        {justAdded ? "Added" : "Add"}
      </button>
    </div>
  );
}
