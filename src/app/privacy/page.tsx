import { PrivacyWithAccounts } from "@/components/legal/PrivacyWithAccounts";
import { PrivacyWithoutAccounts } from "@/components/legal/PrivacyWithoutAccounts";

export const metadata = {
  title: "Privacy Policy | MHS Course Guide",
};

// Inlined at build time (next.config.ts), so the page stays static and ships one version.
export default function PrivacyPage() {
  return process.env.NEXT_PUBLIC_ACCOUNTS_ENABLED === "true" ? (
    <PrivacyWithAccounts />
  ) : (
    <PrivacyWithoutAccounts />
  );
}
