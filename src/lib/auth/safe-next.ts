// Where to send someone after sign-in. Only same-origin paths are allowed, so a crafted
// link can't bounce a fresh session to another site ("//evil.com", "/\evil.com", "https://…").
export function safeNextPath(next: string | null | undefined, fallback = '/account'): string {
  if (!next) return fallback;
  if (!next.startsWith('/') || next.startsWith('//')) return fallback;
  if (next.includes('\\')) return fallback;
  // Control characters (tabs, newlines) are stripped by URL parsers and can turn "/\t/x" into "//x".
  if (/[\u0000-\u001f\u007f]/.test(next)) return fallback;
  return next;
}
