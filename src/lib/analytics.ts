// Invite links carry a one-time token in the fragment. Analytics must never record it.
export function stripInviteToken(url: string): string {
  try {
    const u = new URL(url, 'http://x.invalid');
    if (u.pathname !== '/invite' || !u.hash) return url;
    u.hash = '';
    return /^[a-z][a-z0-9+.-]*:/i.test(url) ? u.toString() : u.pathname + u.search;
  } catch {
    return url;
  }
}
