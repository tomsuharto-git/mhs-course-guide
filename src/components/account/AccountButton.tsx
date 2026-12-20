"use client";

import dynamic from "next/dynamic";

// The flag is read right here, not through accountsEnabled, so the bundler sees a
// constant `false` when it's unset and drops the import: production pages then ship
// no Supabase code at all. Keep it that way when adding header account features.
const AccountMenu =
  process.env.NEXT_PUBLIC_ACCOUNTS_ENABLED === "true"
    ? dynamic(() => import("./AccountMenu"), {
        ssr: false,
        // Same footprint as the menu's own loading state, so the header doesn't jump.
        loading: () => <div aria-hidden className="w-16 h-8 ml-2" />,
      })
    : null;

// Header sign-in control. Renders nothing while accounts are off.
export function AccountButton({ variant = "desktop" }: { variant?: "desktop" | "mobile" }) {
  if (!AccountMenu) return null;
  return <AccountMenu variant={variant} />;
}
