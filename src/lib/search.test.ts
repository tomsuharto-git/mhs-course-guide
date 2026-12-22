import { describe, expect, it } from "vitest";
import { allCourses } from "@/data/courses";
import { filterCourses } from "./search";

const find = (q: string) =>
  filterCourses(allCourses, { q, departments: [], grades: [], levels: [] }).map((c) => c.name);

describe("catalog search", () => {
  it.each([
    ["algebra 2", /^Algebra II/],
    ["spanish 1", /^Spanish I\b/],
    ["calculus", /Calculus/],
    ["calc", /Calc/],
    ["apush", /^AP U\.?S\.? History/],
    ["ap us history", /^AP U\.?S\.? History/],
    ["computer science", /Computer Science/],
    ["psych", /Psychology/],
    ["ap bio", /^AP Biology/],
    ["orchestra", /^Orchestra/],
    ["precalc", /Precalc|Pre-Calc/],
  ])("%s finds it first", (q, first) => {
    expect(find(q)[0]).toMatch(first);
  });

  it("phys ed and gym find PE courses", () => {
    expect(find("phys ed")).toContain("Yoga");
    expect(find("gym")).toContain("Archery");
  });

  it("Spanish 1 leaves Spanish II out of the name matches", () => {
    expect(find("spanish 1").slice(0, 2).every((n) => !/II/.test(n))).toBe(true);
  });

  it("finds by code, and nothing for nonsense", () => {
    expect(find("6003AP")).toContain("AP Chemistry");
    expect(find("zzzz")).toEqual([]);
  });

  it("an empty search keeps the whole catalog in order", () => {
    expect(find("  ")).toEqual(allCourses.map((c) => c.name));
  });
});
