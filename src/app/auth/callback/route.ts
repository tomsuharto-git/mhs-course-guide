import { NextResponse } from 'next/server';
import { accountsEnabled } from '@/lib/accounts-enabled';
import { safeNextPath } from '@/lib/auth/safe-next';
import { createClient } from '@/lib/supabase/server';

// Google sends the visitor back here with a one-time code. Swap it for a session,
// make sure they have a family, then return them to where they started.
export async function GET(request: Request) {
  if (!accountsEnabled) return new NextResponse(null, { status: 404 });

  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get('code');
  const next = safeNextPath(searchParams.get('next'));

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      const { error: familyError } = await supabase.rpc('ensure_family');
      if (!familyError) {
        // TODO(api): behind a proxy that rewrites the host, use x-forwarded-host like the
        // Supabase example. Vercel passes the real host in request.url, so origin is right there.
        return NextResponse.redirect(`${origin}${next}`);
      }
      console.error('ensure_family failed after sign-in', familyError.message);
      // Don't leave them signed in without a family. Local scope clears the cookies before
      // any network call (global scope bails out on a failed revoke and keeps them), and
      // nothing here may stop the redirect to the error page.
      try {
        await supabase.auth.signOut({ scope: 'local' });
      } catch (signOutError) {
        console.error('signOut after failed ensure_family threw', signOutError);
      }
    } else {
      console.error('exchangeCodeForSession failed', error.message);
    }
  }

  return NextResponse.redirect(`${origin}/auth/error`);
}
