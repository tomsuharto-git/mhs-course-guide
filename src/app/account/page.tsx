import type { Metadata } from "next";
import dynamic from "next/dynamic";
import { notFound } from "next/navigation";

export const metadata: Metadata = {
  title: "Your family | MHS Course Guide",
  robots: { index: false },
};

// Read the flag inline (not through accountsEnabled) so a build with accounts off sees a
// constant and leaves the family page, and the Supabase client with it, out of the bundle.
const FamilyPage =
  process.env.NEXT_PUBLIC_ACCOUNTS_ENABLED === "true"
    ? dynamic(() => import("@/components/account/FamilyPage").then((m) => m.FamilyPage))
    : null;

// 404 while accounts are off (production). Everything else runs in the browser: the
// session lives in cookies and row-level security guards every read and write.
export default function AccountPage() {
  if (!FamilyPage) notFound();
  return <FamilyPage />;
}
