"use client";

import dynamic from "next/dynamic";

// Same inline flag check as AccountButton: with accounts off, no Supabase code ships.
const Gate =
  process.env.NEXT_PUBLIC_ACCOUNTS_ENABLED === "true"
    ? dynamic(() => import("./TermsGate").then((m) => m.TermsGate), { ssr: false })
    : null;

export function TermsGateLoader() {
  return Gate ? <Gate /> : null;
}
