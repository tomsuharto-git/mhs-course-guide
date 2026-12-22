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
  // GradesPage has the heading: it names the child.
  return (
    <div className="max-w-5xl print:max-w-none print:p-0! mx-auto px-4 sm:px-6 py-10 sm:py-14">
      <GradesPage />
    </div>
  );
}
