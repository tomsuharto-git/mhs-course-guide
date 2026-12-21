"use client";

import { Analytics } from "@vercel/analytics/next";
import { stripInviteToken } from "@/lib/analytics";

// A client wrapper: the beforeSend callback can't be passed from the server layout.
export function SiteAnalytics() {
  return <Analytics beforeSend={(event) => ({ ...event, url: stripInviteToken(event.url) })} />;
}
