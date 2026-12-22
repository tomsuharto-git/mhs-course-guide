import { TERMS_VERSION } from '@/components/legal/dates';
import { createClient } from '@/lib/supabase/client';
import { previewDeletion } from './delete-account';

// Agreeing to the Terms and Privacy Policy after signing in (20261225000001_terms_acceptance.sql).
// Browser only.

export interface TermsStatus {
  accepted: boolean;
  /**
   * Declining may delete the login: they never agreed to anything and have nothing saved.
   * Anyone else is only signed out, so declining can never delete a family.
   */
  canDelete: boolean;
}

export async function getTermsStatus(): Promise<TermsStatus> {
  const { data, error } = await createClient().from('terms_acceptances').select('terms_version');
  if (error) throw error;
  if (data.some((r) => r.terms_version >= TERMS_VERSION)) return { accepted: true, canDelete: false };
  if (data.length > 0) return { accepted: false, canDelete: false };
  try {
    const p = await previewDeletion();
    return { accepted: false, canDelete: p.deletesFamily && p.children.length === 0 && p.studentLogins === 0 };
  } catch {
    return { accepted: false, canDelete: false };
  }
}

export async function acceptTerms(): Promise<void> {
  const { error } = await createClient().rpc('accept_terms', { p_version: TERMS_VERSION });
  if (error) throw error;
}
