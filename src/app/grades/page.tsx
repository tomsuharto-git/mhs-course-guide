import type { Metadata } from "next";
import dynamic from "next/dynamic";
import { notFound } from "next/navigation";

export const metadata: Metadata = {
  title: "Grades | MHS Course Guide",
  robots: { index: false },
};

// Read the flag inline (not through accountsEnabled) so a build with accounts off sees a
// constant and leaves the Grades page, and the Supabase client with it, out of the bundle.
const GradesPage =
  process.env.NEXT_PUBLIC_ACCOUNTS_ENABLED === "true"
    ? dynamic(() => import("@/components/grades/GradesPage").then((m) => m.GradesPage))
    : null;

// 404 while accounts are off (production).
export default function Page() {
  if (!GradesPage) notFound();
  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-10 sm:py-14">
      <h1 className="mb-6 text-3xl sm:text-4xl font-[family-name:var(--font-heading)] text-text tracking-wide">
        Grades
      </h1>
      <GradesPage />
    </div>
  );
}
