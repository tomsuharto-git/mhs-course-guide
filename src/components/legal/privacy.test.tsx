// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import PrivacyPage from '@/app/privacy/page';
import TermsPage from '@/app/terms/page';
import { ACCOUNTS_POLICY_DATE } from './dates';

// The pages read the flag at render time, as next build does once (it inlines the value).
function render(page: () => React.ReactElement, flag: string | undefined): string {
  if (flag === undefined) vi.stubEnv('NEXT_PUBLIC_ACCOUNTS_ENABLED', undefined as unknown as string);
  else vi.stubEnv('NEXT_PUBLIC_ACCOUNTS_ENABLED', flag);
  return renderToStaticMarkup(page());
}

function text(html: string): string {
  const div = document.createElement('div');
  div.innerHTML = html;
  return (div.textContent ?? '').replace(/\s+/g, ' ');
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('accounts off: the pages are exactly what production shows today', () => {
  // The snapshots were written from the pages as they were before accounts (commit ca5d13f).
  test('privacy', async () => {
    await expect(render(PrivacyPage, undefined)).toMatchFileSnapshot('./__snapshots__/privacy-accounts-off.html');
  });
  test('terms', async () => {
    await expect(render(TermsPage, undefined)).toMatchFileSnapshot('./__snapshots__/terms-accounts-off.html');
  });
  test('anything but exactly "true" counts as off', () => {
    expect(render(PrivacyPage, 'TRUE')).toBe(render(PrivacyPage, undefined));
    expect(render(TermsPage, '1')).toBe(render(TermsPage, undefined));
  });
});

describe('privacy policy', () => {
  test('accounts off: the page still says there are no accounts', () => {
    const t = text(render(PrivacyPage, undefined));
    expect(t).toContain('This site has no accounts');
    expect(t).toContain('No accounts, sign-ins, or passwords');
    expect(t).toContain('Last updated December 22, 2026');
  });

  test('accounts on: it lists every kind of data stored', () => {
    const t = text(render(PrivacyPage, 'true'));
    for (const s of [
      'email address',
      'profile picture link',
      'Google account ID',
      'photo',
      'grades',
      'who last changed a course or grade',
      'IP address',
      'browser',
      'invites you create',
      'the date you last used the site',
    ]) {
      expect(t).toContain(s);
    }
  });

  test('accounts on: it never claims there are no accounts, names or database', () => {
    const t = text(render(PrivacyPage, 'true'));
    expect(t).not.toMatch(/no accounts/i);
    expect(t).not.toMatch(/no names/i);
    expect(t).not.toMatch(/no database/i);
    expect(t).not.toMatch(/never asks for your name/i);
    expect(t).not.toMatch(/no sign-up, no login/i);
    expect(t).not.toMatch(/September 1, 2026|December 22, 2026/);
  });

  test('accounts on: it states 13 or older, four years and 8 weeks', () => {
    const t = text(render(PrivacyPage, 'true'));
    expect(t).toContain('13 or older');
    expect(t).toContain('four years');
    expect(t).toContain('8 weeks');
  });

  test('accounts on: it never says the download holds everything', () => {
    const t = text(render(PrivacyPage, 'true'));
    expect(t).not.toMatch(/download (or delete )?everything/i);
    expect(t).not.toMatch(/download all/i);
    expect(t).toContain("You can download your children\u2019s plans and grades, and delete everything yourself.");
  });

  test('accounts on: logs, photos and inactive accounts are described as the code behaves', () => {
    const t = text(render(PrivacyPage, 'true'));
    expect(t).toContain(
      'Supabase and Vercel keep standard technical logs of requests, including sign-ins, sign-outs and session renewals. These logs include IP addresses.',
    );
    expect(t).toContain(
      "When your family\u2019s data is deleted, its photos are removed right away, or within about a week if that fails.",
    );
    expect(t).not.toContain('Photos are removed when the account is deleted');
    expect(t).toContain("When an inactive family\u2019s data is deleted, its photos are removed within about a week.");
  });

  test('accounts on: sign-in activity is named in the request logs, with no retention promise', () => {
    const t = text(render(PrivacyPage, 'true'));
    // Supabase keeps auth logs in its own logging service, not in auth.audit_log_entries,
    // so the site can't promise how long they are kept.
    expect(t).not.toContain('log of account activity');
    expect(t).not.toContain('kept until your account is deleted');
  });

  test('accounts on: both pages show the shared accounts date', () => {
    expect(text(render(PrivacyPage, 'true'))).toContain(`Last updated ${ACCOUNTS_POLICY_DATE}`);
    expect(text(render(TermsPage, 'true'))).toContain(`Last updated ${ACCOUNTS_POLICY_DATE}`);
  });

  test('accounts on: the unchanged sections are kept word for word', () => {
    const on = text(render(PrivacyPage, 'true'));
    const off = render(PrivacyPage, undefined);
    for (const id of ['who', 'analytics', 'chat', 'contact']) {
      const div = document.createElement('div');
      div.innerHTML = off;
      const section = div.querySelector(`section#${id}`);
      expect(section, id).not.toBeNull();
      expect(on).toContain((section!.textContent ?? '').replace(/\s+/g, ' '));
    }
  });

  test('both versions keep the not-affiliated disclaimer and use no em dashes', () => {
    for (const flag of [undefined, 'true']) {
      const t = text(render(PrivacyPage, flag));
      expect(t).toContain('not affiliated with, endorsed by, or operated by');
    }
    expect(text(render(PrivacyPage, 'true'))).not.toContain('\u2014');
  });
});

describe('terms', () => {
  test('accounts off: no Accounts section', () => {
    expect(text(render(TermsPage, undefined))).not.toContain('Keep invite links private');
  });

  test('accounts on: an Accounts section with the age, children, invites and records rules', () => {
    const html = render(TermsPage, 'true');
    const t = text(html);
    expect(html).toContain('id="accounts"');
    expect(t).toContain('13 or older');
    expect(t).toContain('parent or guardian');
    expect(t).toMatch(/invite links? private/i);
    expect(t).toContain('not school records');
    expect(t).toContain('This is not an official school website.');
    expect(t).not.toMatch(/September 1, 2026|December 22, 2026/);
  });
});
