import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  env: {
    // Next only inlines NEXT_PUBLIC_* values that are set at build time; an unset one
    // stays a runtime lookup. Always inline it (empty when unset) so a build with
    // accounts off sees a constant and drops every Supabase import from the browser bundle.
    NEXT_PUBLIC_ACCOUNTS_ENABLED: process.env.NEXT_PUBLIC_ACCOUNTS_ENABLED ?? "",
  },
};

export default nextConfig;
