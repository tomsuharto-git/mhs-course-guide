import type { Metadata } from "next";
import dynamic from "next/dynamic";
import { notFound } from "next/navigation";

export const metadata: Metadata = {
  title: "Join a family | MHS Course Guide",
  robots: { index: false },
};

// Read the flag inline (not through accountsEnabled) so a build with accounts off sees a
// constant and leaves the invite page, and the Supabase client with it, out of the bundle.
const InvitePage =
  process.env.NEXT_PUBLIC_ACCOUNTS_ENABLED === "true"
    ? dynamic(() => import("@/components/account/InvitePage").then((m) => m.InvitePage))
    : null;

// 404 while accounts are off (production). The token lives in the URL fragment, which the
// server never sees; the page moves it to session storage in the browser.
export default function InviteRoute() {
  if (!InvitePage) notFound();
  return <InvitePage />;
}
