// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

const { auth, del, order, resets, downloadMyData } = vi.hoisted(() => {
  const order: string[] = [];
  return {
    order,
    auth: {
      getSession: vi.fn(),
      signOut: vi.fn(async () => {
        order.push('signOut');
        return { error: { message: 'user gone' } };
      }),
    },
    del: { previewDeletion: vi.fn(), deleteAccount: vi.fn() },
    resets: {
      resetChildPlanSyncs: vi.fn(() => order.push('resetPlans')),
      resetChildGradesSyncs: vi.fn(() => order.push('resetGrades')),
      forgetAllPartialImports: vi.fn(() => order.push('forgetImports')),
    },
    downloadMyData: vi.fn(async () => {}),
  };
});
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({ auth }) }));
vi.mock('@/lib/accounts/delete-account', async (orig) => ({
  ...(await orig<typeof import('@/lib/accounts/delete-account')>()),
  ...del,
}));
vi.mock('@/lib/journey/use-child-plan', () => ({ resetChildPlanSyncs: resets.resetChildPlanSyncs }));
vi.mock('@/lib/grades/use-child-grades', () => ({ resetChildGradesSyncs: resets.resetChildGradesSyncs }));
vi.mock('@/lib/accounts/import-plan', async (orig) => ({
  ...(await orig<typeof import('@/lib/accounts/import-plan')>()),
  forgetAllPartialImports: resets.forgetAllPartialImports,
}));
vi.mock('@/lib/accounts/export', async (orig) => ({
  ...(await orig<typeof import('@/lib/accounts/export')>()),
  downloadMyData,
}));

import { DeleteAccount } from './DeleteAccount';
import { nav } from '@/lib/accounts/family';
import { DeleteAccountError, type DeletionPreview } from '@/lib/accounts/delete-account';

const BACKUPS = "Backups keep a copy for up to 8 weeks. A plan saved on this device without signing in isn't affected.";
const kid = (id: string, name: string) => ({ id, name });

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, String(v)),
  };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
beforeEach(() => {
  vi.clearAllMocks();
  order.length = 0;
  vi.stubGlobal('localStorage', memoryStorage());
  vi.stubGlobal('sessionStorage', memoryStorage());
  auth.getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } } });
  nav.go = vi.fn((url: string) => {
    order.push(`go:${url}`);
  });
});

async function open(role: 'parent' | 'student', preview: DeletionPreview, childCount = preview.children.length) {
  del.previewDeletion.mockResolvedValue(preview);
  render(<DeleteAccount role={role} childCount={childCount} />);
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Delete my account' })));
}

const dialogText = () => screen.getByRole('dialog').textContent ?? '';
const field = () => screen.getByLabelText('Type delete to confirm') as HTMLInputElement;
const confirmButton = () => screen.getByRole('button', { name: /Delete permanently|Deleting/ }) as HTMLButtonElement;

describe('DeleteAccount', () => {
  it('each case shows its copy and names the children', async () => {
    const cases: [string, 'parent' | 'student', DeletionPreview, string[], string[], number?][] = [
      ['one child', 'parent', { deletesFamily: true, children: [kid('c1', 'Zavien')], studentLogins: 0 },
        ["This deletes your account and everything saved for Zavien: plans, grades and photos. It can't be undone."],
        ['linked student']],
      ['two children', 'parent', { deletesFamily: true, children: [kid('c1', 'Zavien'), kid('c2', 'Maya')], studentLogins: 0 },
        ['everything saved for Zavien and Maya: plans'], []],
      ['three children and logins', 'parent',
        { deletesFamily: true, children: [kid('a', 'A'), kid('b', 'B'), kid('c', 'C')], studentLogins: 2 },
        ['everything saved for A, B and C: plans',
          '2 linked student logins will lose this too. They can still sign in, but start empty.'], []],
      ['one login', 'parent', { deletesFamily: true, children: [kid('c1', 'Zavien')], studentLogins: 1 },
        ['1 linked student login will lose this too. They can still sign in, but start empty.'], []],
      ['no children', 'parent', { deletesFamily: true, children: [], studentLogins: 0 },
        ["This deletes your account. It can't be undone."], ['everything saved']],
      ['co-parent', 'parent', { deletesFamily: false, children: [], studentLogins: 0 },
        ['This deletes your account. The children, their plans and grades stay with the other parent.'],
        ["can't be undone", 'linked student', 'Your family stays'], 2],
      ['co-parent, no children', 'parent', { deletesFamily: false, children: [], studentLogins: 0 },
        ['This deletes your account. Your family stays with the other parent.'],
        ['The children', "can't be undone", 'linked student'], 0],
      ['student', 'student', { deletesFamily: false, children: [], studentLogins: 0 },
        ['This deletes your login. Your profile, plan and grades stay with your family.'], ['other parent']],
    ];
    for (const [name, role, preview, shown, hidden, childCount] of cases) {
      await open(role, preview, childCount);
      const text = dialogText();
      for (const s of [...shown, BACKUPS]) expect(text, name).toContain(s);
      for (const s of hidden) expect(text, name).not.toContain(s);
      expect(text, name).not.toContain('\u2014');
      cleanup();
    }
  });

  it('moves focus into a labelled dialog, and Escape cancels', async () => {
    await open('parent', { deletesFamily: false, children: [], studentLogins: 0 });
    const dialog = screen.getByRole('dialog');
    expect(dialog.getAttribute('aria-labelledby')).toBeTruthy();
    expect(document.activeElement).toBe(field());
    fireEvent.keyDown(field(), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Delete my account' }));
  });

  it('the button stays disabled until the field says delete', async () => {
    await open('parent', { deletesFamily: false, children: [], studentLogins: 0 });
    expect(confirmButton().disabled).toBe(true);
    fireEvent.change(field(), { target: { value: 'delet' } });
    expect(confirmButton().disabled).toBe(true);
    fireEvent.change(field(), { target: { value: '  DeLeTe ' } });
    expect(confirmButton().disabled).toBe(false);
  });

  it('sends the preview it showed and blocks a second click while deleting', async () => {
    const preview = { deletesFamily: true, children: [kid('c1', 'Zavien')], studentLogins: 0 };
    await open('parent', preview);
    let finish!: () => void;
    del.deleteAccount.mockReturnValue(new Promise<void>((r) => (finish = r)));
    fireEvent.change(field(), { target: { value: 'delete' } });
    fireEvent.click(confirmButton());
    fireEvent.click(confirmButton());
    expect(del.deleteAccount).toHaveBeenCalledTimes(1);
    expect(del.deleteAccount).toHaveBeenCalledWith(preview);
    expect(confirmButton().textContent).toBe('Deleting…');
    expect(confirmButton().disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Cancel' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.keyDown(field(), { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBeTruthy();
    await act(async () => finish());
  });

  it('a changed family shows the reload message', async () => {
    await open('parent', { deletesFamily: false, children: [], studentLogins: 0 });
    del.deleteAccount.mockRejectedValue(new DeleteAccountError('family-changed', false));
    fireEvent.change(field(), { target: { value: 'delete' } });
    await act(async () => fireEvent.click(confirmButton()));
    expect(screen.getByRole('alert').textContent).toBe(
      'Your family changed since you opened this. Reload the page and check again.',
    );
    expect(nav.go).not.toHaveBeenCalled();
    expect(confirmButton().disabled).toBe(false);
  });

  it('after a failure, focus goes back to the field', async () => {
    await open('parent', { deletesFamily: false, children: [], studentLogins: 0 });
    del.deleteAccount.mockRejectedValue(new DeleteAccountError('failed', false));
    fireEvent.change(field(), { target: { value: 'delete' } });
    await act(async () => fireEvent.click(confirmButton()));
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(document.activeElement).toBe(field());
  });

  it('describes the dialog with the linked-students and backups lines', async () => {
    await open('parent', { deletesFamily: true, children: [kid('c1', 'Zavien')], studentLogins: 1 });
    const ids = (screen.getByRole('dialog').getAttribute('aria-describedby') ?? '').split(' ');
    const texts = ids.map((id) => document.getElementById(id)?.textContent);
    expect(texts).toEqual([
      '1 linked student login will lose this too. They can still sign in, but start empty.',
      BACKUPS,
    ]);
    cleanup();
    await open('student', { deletesFamily: false, children: [], studentLogins: 0 });
    const only = screen.getByRole('dialog').getAttribute('aria-describedby') ?? '';
    expect(only.split(' ').map((id) => document.getElementById(id)?.textContent)).toEqual([BACKUPS]);
  });

  it('a failure after photo removal says so', async () => {
    await open('parent', { deletesFamily: true, children: [kid('c1', 'Zavien')], studentLogins: 0 });
    del.deleteAccount.mockRejectedValue(new DeleteAccountError('failed', true));
    fireEvent.change(field(), { target: { value: 'delete' } });
    await act(async () => fireEvent.click(confirmButton()));
    expect(screen.getByRole('alert').textContent).toBe(
      "Your account wasn't deleted, but some photos may have been removed. Try again.",
    );
  });

  it('success clears syncs and the user\'s storage before navigating', async () => {
    localStorage.setItem('mhs-active-child:u1', 'c1');
    localStorage.setItem('mhs-journey-plan', '{"9":["x"]}');
    localStorage.setItem('mhs-device-offer-dismissed:u1:aaaa0001', '1');
    localStorage.setItem('mhs-device-offer-dismissed:u1:aaaa0002', '1');
    localStorage.setItem('mhs-device-offer-dismissed:u2:aaaa0001', '1');
    sessionStorage.setItem('mhs-invite-token', 'tok');
    sessionStorage.setItem('mhs-join-notice', 'note');
    await open('parent', { deletesFamily: true, children: [kid('c1', 'Zavien')], studentLogins: 0 });
    del.deleteAccount.mockImplementation(async () => {
      order.push('delete');
    });
    fireEvent.change(field(), { target: { value: 'delete' } });
    await act(async () => fireEvent.click(confirmButton()));
    expect(order).toEqual(['delete', 'resetPlans', 'resetGrades', 'forgetImports', 'signOut', 'go:/']);
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(localStorage.getItem('mhs-active-child:u1')).toBeNull();
    expect(localStorage.getItem('mhs-journey-plan')).toBe('{"9":["x"]}');
    expect(localStorage.getItem('mhs-device-offer-dismissed:u1:aaaa0001')).toBeNull();
    expect(localStorage.getItem('mhs-device-offer-dismissed:u1:aaaa0002')).toBeNull();
    // Another user's dismissal on this device stays.
    expect(localStorage.getItem('mhs-device-offer-dismissed:u2:aaaa0001')).toBe('1');
    expect(sessionStorage.getItem('mhs-invite-token')).toBeNull();
    expect(sessionStorage.getItem('mhs-join-notice')).toBeNull();
  });

  it('navigates home even if the local sign-out throws', async () => {
    await open('student', { deletesFamily: false, children: [], studentLogins: 0 });
    del.deleteAccount.mockResolvedValue(undefined);
    auth.signOut.mockRejectedValueOnce(new Error('offline'));
    fireEvent.change(field(), { target: { value: 'delete' } });
    await act(async () => fireEvent.click(confirmButton()));
    expect(nav.go).toHaveBeenCalledWith('/');
  });

  it('the download is offered inside the confirmation', async () => {
    await open('parent', { deletesFamily: true, children: [kid('c1', 'Zavien')], studentLogins: 0 });
    const dialog = screen.getByRole('dialog');
    const download = screen.getByRole('button', { name: 'Download my data' });
    expect(dialog.contains(download)).toBe(true);
    await act(async () => fireEvent.click(download));
    expect(downloadMyData).toHaveBeenCalledTimes(1);
  });

  it('shows one download button, open or closed', async () => {
    render(<DeleteAccount role="parent" childCount={1} />);
    expect(screen.getAllByRole('button', { name: 'Download my data' })).toHaveLength(1);
    cleanup();
    await open('parent', { deletesFamily: true, children: [kid('c1', 'Zavien')], studentLogins: 0 });
    const downloads = screen.getAllByRole('button', { name: 'Download my data' });
    expect(downloads).toHaveLength(1);
    expect(screen.getByRole('dialog').contains(downloads[0])).toBe(true);
  });

  it('a failed preview shows an error and opens nothing', async () => {
    del.previewDeletion.mockRejectedValue(new Error('offline'));
    render(<DeleteAccount role="parent" childCount={0} />);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Delete my account' })));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('alert').textContent).toBe("Couldn't check what would be deleted. Try again.");
  });
});
