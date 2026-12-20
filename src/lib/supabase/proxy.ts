import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { accountsEnabled } from '@/lib/accounts-enabled';
import type { Database } from './database.types';

// Refreshes the Supabase session cookie on account routes. Follows the current Supabase
// Next.js example, minus its login redirect: signed-out visitors may browse.
export async function updateSession(request: NextRequest): Promise<NextResponse> {
  let supabaseResponse = NextResponse.next({ request });

  // With accounts off (production for now) the Supabase env vars aren't set: do nothing.
  if (!accountsEnabled) return supabaseResponse;

  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options),
          );
          // Cache headers that stop a CDN from caching a response that sets auth cookies.
          Object.entries(headers ?? {}).forEach(([key, value]) =>
            supabaseResponse.headers.set(key, value),
          );
        },
      },
    },
  );

  // Don't put code between createServerClient and getClaims (Supabase's guidance).
  await supabase.auth.getClaims();

  return supabaseResponse;
}
