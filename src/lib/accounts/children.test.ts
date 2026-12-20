import { describe, expect, it } from 'vitest';
import { childErrorMessage, childPhotoPath, withCacheBust } from './children';

describe('childPhotoPath', () => {
  it('is exactly {family_id}/{child_id}.jpg', () => {
    expect(childPhotoPath({ family_id: 'f1', id: 'c1' })).toBe('f1/c1.jpg');
  });
});

describe('withCacheBust', () => {
  it('keeps the token and adds a version', () => {
    const url = withCacheBust(
      'http://127.0.0.1:54321/storage/v1/object/sign/child-photos/f/c.jpg?token=abc',
      '2026-12-20T10:00:00.123+00:00',
    );
    const parsed = new URL(url);
    expect(parsed.searchParams.get('token')).toBe('abc');
    expect(parsed.searchParams.get('v')).toBe('2026-12-20T10:00:00.123+00:00');
  });
});

describe('childErrorMessage', () => {
  it('names the 6-child limit', () => {
    expect(childErrorMessage({ message: 'A family can have at most 6 children' })).toBe(
      'A family can have up to 6 children.',
    );
  });
  it('falls back to a generic line', () => {
    expect(childErrorMessage(new Error('boom'))).toBe('Something went wrong. Try again.');
  });
});
