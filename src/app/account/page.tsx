import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FamilyPage } from "@/components/account/FamilyPage";
import { accountsEnabled } from "@/lib/accounts-enabled";

export const metadata: Metadata = {
  title: "Your family | MHS Course Guide",
  robots: { index: false },
};

// 404 while accounts are off (production). Everything else runs in the browser: the
// session lives in cookies and row-level security guards every read and write.
export default function AccountPage() {
  if (!accountsEnabled) notFound();
  return <FamilyPage />;
}
