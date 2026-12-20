import type { NextRequest } from 'next/server';
import { updateSession } from '@/lib/supabase/proxy';

export async function proxy(request: NextRequest) {
  return updateSession(request);
}

// Account routes only. Matching catalog pages would run the proxy on every request
// and cost us nothing but latency; those pages stay static.
export const config = {
  matcher: ['/account/:path*', '/kids/:path*', '/invite/:path*', '/auth/:path*'],
};
