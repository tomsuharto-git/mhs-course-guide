import { createClient } from '@supabase/supabase-js';

// Free Supabase projects pause after 7 days without activity. A daily schedule
// (vercel.json) calls this route, which makes one RPC call (public.keepalive(), a
// security-definer function returning 1) so the database sees traffic. anon has no
// select on any table, so a table count would be refused before reaching a row.
//
// Deliberately independent of NEXT_PUBLIC_ACCOUNTS_ENABLED and of cookies/sessions.
// The route reveals nothing, so it is not protected.
// TODO(perf): drop this (and the schedule in vercel.json) if the project moves to Pro.
export const dynamic = 'force-dynamic';

export async function GET() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  // Production has neither until accounts launch: nothing to keep awake.
  if (!url || !key) return new Response(null, { status: 204 });

  const supabase = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { error } = await supabase.rpc('keepalive');
  if (error) {
    console.error('keepalive failed:', error.message);
    return new Response(null, { status: 503 });
  }
  return new Response(null, { status: 204 });
}
