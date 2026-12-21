import { describe, expect, it } from 'vitest';
import { authCallbackUrl, safeNextPath } from './safe-next';

const BASE = 'http://x.invalid';

// A result is safe if it's a path that, resolved against any origin, stays on that origin
// and doesn't start with "//" (which a browser would read as another host).
function expectOnSite(result: string) {
  expect(result.startsWith('/')).toBe(true);
  expect(result.startsWith('//')).toBe(false);
  const resolved = new URL(result, BASE);
  expect(resolved.origin).toBe(BASE);
  expect(resolved.pathname.startsWith('//')).toBe(false);
}

describe('safeNextPath', () => {
  it('keeps same-origin paths', () => {
    expect(safeNextPath('/courses')).toBe('/courses');
    expect(safeNextPath('/planner?x=1#p=1')).toBe('/planner?x=1#p=1');
    expect(safeNextPath('/')).toBe('/');
  });

  it('keeps a share link query and hash intact', () => {
    expect(safeNextPath('/planner?x=1#s=a|b||')).toBe('/planner?x=1#s=a|b||');
    expect(safeNextPath('/planner#p=1001,2002|3003||4004')).toBe('/planner#p=1001,2002|3003||4004');
  });

  it('falls back to /account when missing', () => {
    expect(safeNextPath(null)).toBe('/account');
    expect(safeNextPath(undefined)).toBe('/account');
    expect(safeNextPath('')).toBe('/account');
  });

  it('rejects anything that could leave the site', () => {
    for (const bad of [
      '//evil.com',
      '///evil.com',
      '/\\evil.com',
      '\\\\evil.com',
      'https://evil.com',
      'evil.com',
      'javascript:alert(1)',
      '/\t/evil.com',
      '/\n/evil.com',
      '/.//evil.com',
      '/..//evil.com',
    ]) {
      expect(safeNextPath(bad)).toBe('/account');
    }
  });

  it('keeps encoded or look-alike slashes on this site', () => {
    for (const odd of ['/.%2F%2Fevil.com', '/%E3%80%80/evil.com', '/\uFF0F\uFF0Fevil.com', '/\uFF0Fevil.com']) {
      expectOnSite(safeNextPath(odd));
    }
  });

  it('rejects overly long input', () => {
    expect(safeNextPath('/' + 'a'.repeat(2047))).toBe('/' + 'a'.repeat(2047));
    expect(safeNextPath('/' + 'a'.repeat(2048))).toBe('/account');
  });

  it('uses the given fallback', () => {
    expect(safeNextPath('//x', '/')).toBe('/');
    expect(safeNextPath('/.//evil.com', '/')).toBe('/');
  });
});

describe('authCallbackUrl', () => {
  it('carries path, query and hash as an encoded next', () => {
    const url = authCallbackUrl('http://localhost:3000', {
      pathname: '/planner',
      search: '?x=1',
      hash: '#s=a|b||',
    });
    const parsed = new URL(url);
    expect(parsed.origin + parsed.pathname).toBe('http://localhost:3000/auth/callback');
    expect(parsed.hash).toBe('');
    expect(parsed.searchParams.get('next')).toBe('/planner?x=1#s=a|b||');
  });

  it('round-trips through safeNextPath', () => {
    const url = authCallbackUrl('http://localhost:3000', { pathname: '/courses', search: '', hash: '' });
    expect(safeNextPath(new URL(url).searchParams.get('next'))).toBe('/courses');
  });

  it('uses the open share hash when the address bar no longer has it', () => {
    const loc = { pathname: '/planner', search: '', hash: '' };
    const next = (h?: string | null) =>
      new URL(authCallbackUrl('http://localhost:3000', loc, h)).searchParams.get('next');
    expect(next('#p=1001H|||')).toBe('/planner#p=1001H|||');
    expect(safeNextPath(next('#p=1001H|||'))).toBe('/planner#p=1001H|||');
    expect(next(null)).toBe('/planner');
  });

  it('drops the hash on /invite so a token never reaches a URL', () => {
    const next = new URL(
      authCallbackUrl('http://localhost:3000', { pathname: '/invite', search: '?a=1', hash: '#secrettoken' }, '#secrettoken'),
    ).searchParams.get('next');
    expect(next).toBe('/invite?a=1');
  });
});
