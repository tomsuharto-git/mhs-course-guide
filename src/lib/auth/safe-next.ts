// Where to send someone after sign-in. Only same-origin paths are allowed, so a crafted
// link can't bounce a fresh session to another site ("//evil.com", "/\evil.com", "/.//evil.com", "https://…").
const BASE = 'http://x.invalid';
const MAX_LENGTH = 2048;

export function safeNextPath(next: string | null | undefined, fallback = '/account'): string {
  if (!next || next.length > MAX_LENGTH) return fallback;
  if (!next.startsWith('/') || next.startsWith('//')) return fallback;
  if (next.includes('\\')) return fallback;
  // Control characters (tabs, newlines) are stripped by URL parsers and can turn "/\t/x" into "//x".
  if (/[\u0000-\u001f\u007f]/.test(next)) return fallback;

  // Resolve it the way a browser would, then check what it actually became:
  // "/.//evil.com" normalises to the path "//evil.com", which a Location header reads as a host.
  let resolved: URL;
  try {
    resolved = new URL(next, BASE);
  } catch {
    return fallback;
  }
  if (resolved.origin !== BASE || resolved.pathname.startsWith('//')) return fallback;
  return resolved.pathname + resolved.search + resolved.hash;
}

// The OAuth redirectTo: back to our callback, with the full current location (path, query
// and hash) carried as an encoded `next`. The planner strips a share hash from the address
// bar once it has read it, so pass the open preview's hash as `shareHash` to bring the
// visitor back to the same shared plan after sign-in.
export function authCallbackUrl(
  origin: string,
  location: { pathname: string; search: string; hash: string },
  shareHash?: string | null,
): string {
  // An invite token lives in the hash of /invite: never let it ride along into a URL.
  const hash = location.pathname === '/invite' ? '' : shareHash || location.hash;
  const next = location.pathname + location.search + hash;
  return `${origin}/auth/callback?next=${encodeURIComponent(next)}`;
}
