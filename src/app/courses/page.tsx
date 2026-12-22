import { CourseCatalog } from "@/components/courses/CourseCatalog";

export const metadata = {
  title: "Course Catalog | MHS Course Guide",
};

export default function CoursesPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
      <h1 className="mb-7 font-[family-name:var(--font-heading)] text-5xl leading-none">Course catalog 2026–27</h1>
      <CourseCatalog />
    </div>
  );
}
