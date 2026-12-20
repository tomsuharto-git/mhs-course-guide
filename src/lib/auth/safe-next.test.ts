import { describe, expect, it } from 'vitest';
import { safeNextPath } from './safe-next';

describe('safeNextPath', () => {
  it('keeps same-origin paths', () => {
    expect(safeNextPath('/courses')).toBe('/courses');
    expect(safeNextPath('/planner?x=1#p=1')).toBe('/planner?x=1#p=1');
    expect(safeNextPath('/')).toBe('/');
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
    ]) {
      expect(safeNextPath(bad)).toBe('/account');
    }
  });

  it('uses the given fallback', () => {
    expect(safeNextPath('//x', '/')).toBe('/');
  });
});
