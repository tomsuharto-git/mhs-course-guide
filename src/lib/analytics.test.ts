import { describe, expect, it } from 'vitest';
import { stripInviteToken } from './analytics';

describe('stripInviteToken', () => {
  it('removes the fragment on /invite', () => {
    expect(stripInviteToken('https://mhs-course-guide.vercel.app/invite#abc')).toBe('https://mhs-course-guide.vercel.app/invite');
    expect(stripInviteToken('/invite?x=1#abc')).toBe('/invite?x=1');
  });
  it('leaves other URLs alone, including share links', () => {
    expect(stripInviteToken('https://x.app/planner#s=1|2||')).toBe('https://x.app/planner#s=1|2||');
    expect(stripInviteToken('https://x.app/invite-me#a')).toBe('https://x.app/invite-me#a');
  });
});
