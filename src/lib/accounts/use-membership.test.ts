// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

const getMembership = vi.fn();
vi.mock('./family', () => ({ getMembership: () => getMembership() }));

const { useMembership } = await import('./use-membership');

describe('useMembership', () => {
  it("loads the caller's row", async () => {
    const m = { userId: 'u1', familyId: 'f1', role: 'parent', childId: null };
    getMembership.mockResolvedValueOnce(m);
    const { result } = renderHook(() => useMembership());
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.membership).toEqual(m);
    expect(result.current.error).toBe(false);
  });

  it('reports errors without throwing, and reload recovers', async () => {
    getMembership.mockRejectedValueOnce(new Error('x'));
    const { result } = renderHook(() => useMembership());
    await waitFor(() => expect(result.current.error).toBe(true));
    expect(result.current.membership).toBeNull();
    getMembership.mockResolvedValueOnce({ userId: 'u1', familyId: 'f1', role: 'student', childId: 'c1' });
    await result.current.reload();
    await waitFor(() => expect(result.current.membership?.role).toBe('student'));
    expect(result.current.error).toBe(false);
  });
});
