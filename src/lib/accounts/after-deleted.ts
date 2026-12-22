import { createClient } from '@/lib/supabase/client';
import { resetChildGradesSyncs } from '@/lib/grades/use-child-grades';
import { resetChildPlanSyncs } from '@/lib/journey/use-child-plan';
import { setActiveChildId } from './active-child';
import { INVITE_TOKEN_KEY, JOIN_NOTICE_KEY, nav } from './family';
import { forgetAllPartialImports, forgetDeviceOffers } from './import-plan';

// The account is gone. Stop every child's saves first, so nothing retries and the page has no
// unsaved edits to ask "Leave site?" about, then forget this browser's session and go home.
// Every key that carries the user's id goes too, and the invite and join-notice keys. The
// device plan (mhs-journey-plan) belongs to the browser, not the account: it stays.
export async function afterDeleted(): Promise<void> {
  resetChildPlanSyncs();
  resetChildGradesSyncs();
  forgetAllPartialImports();
  const supabase = createClient();
  let userId: string | undefined;
  try {
    userId = (await supabase.auth.getSession()).data.session?.user.id;
  } catch {
    // No session to read: there is no active-child key to find either.
  }
  try {
    // The server no longer knows this user, so a local sign-out is all there is; its result
    // doesn't matter.
    await supabase.auth.signOut({ scope: "local" });
  } catch {
    // Nothing to do: the session can't be used any more.
  }
  if (userId) {
    setActiveChildId(userId, null);
    forgetDeviceOffers(userId);
  }
  try {
    sessionStorage.removeItem(INVITE_TOKEN_KEY);
    sessionStorage.removeItem(JOIN_NOTICE_KEY);
  } catch {
    // Storage refused: nothing was stored there.
  }
  nav.go("/");
}
