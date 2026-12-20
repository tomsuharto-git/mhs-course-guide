// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { decodeShareHash } from '@/lib/journey/share-link';
import { SharedPlanView } from './SharedPlanView';

afterEach(cleanup);

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const SAVE_ERROR = "Couldn't save on this device. Your browser may be blocking storage.";

function setup(opts: { deviceHasPlan: boolean | (() => boolean); onSave?: () => boolean; hash?: string }) {
  const shared = decodeShareHash(opts.hash ?? '#p=|1108||')!;
  const onSave = vi.fn(opts.onSave ?? (() => true));
  const onDiscard = vi.fn();
  const has = opts.deviceHasPlan;
  render(
    <SharedPlanView
      shared={shared}
      deviceHasSavedPlan={typeof has === 'function' ? has : () => has}
      onDiscard={onDiscard}
      onSave={onSave}
    />,
  );
  return { onSave, onDiscard };
}

describe('SharedPlanView replace confirm', () => {
  it('closes the confirm when a pick changes, so "Leave it out" can never replace the plan', () => {
    const { onSave } = setup({ deviceHasPlan: true });
    fireEvent.click(button('Journalism I'));
    fireEvent.click(button('Save to this device'));
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    fireEvent.click(button('Leave it out'));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Replace' })).toBeNull();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('Replace saves the picked plan', () => {
    const { onSave } = setup({ deviceHasPlan: true });
    fireEvent.click(button('Journalism I'));
    fireEvent.click(button('Save to this device'));
    fireEvent.click(button('Replace'));
    expect(onSave).toHaveBeenCalledWith({ 9: [], 10: ['journalism-1'], 11: [], 12: [] });
  });

  it('asks the device at save time whether a plan exists (another tab may have saved)', () => {
    let deviceHasPlan = false;
    const { onSave } = setup({ deviceHasPlan: () => deviceHasPlan, hash: '#s=geom-h|||' });
    deviceHasPlan = true; // another tab saved after this view opened
    fireEvent.click(button('Save to this device'));
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole('alertdialog')).toBeTruthy();
  });

  it('saves without asking when the device has no plan', () => {
    const { onSave } = setup({ deviceHasPlan: false, hash: '#s=geom-h|||' });
    fireEvent.click(button('Save to this device'));
    expect(onSave).toHaveBeenCalledTimes(1);
  });
});

describe('SharedPlanView repeated legacy code', () => {
  it('offers one picker per occurrence and stops picking the same course twice', () => {
    setup({ deviceHasPlan: false, hash: '#p=||1108,1108|' });
    const journalism = screen.getAllByRole('button', { name: 'Journalism I' });
    expect(journalism).toHaveLength(2);
    fireEvent.click(journalism[0]);
    expect((screen.getAllByRole('button', { name: 'Journalism I' })[1] as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('SharedPlanView when saving fails', () => {
  it('stays open and says why', () => {
    const { onSave } = setup({ deviceHasPlan: false, hash: '#s=geom-h|||', onSave: () => false });
    fireEvent.click(button('Save to this device'));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(screen.getByText(SAVE_ERROR)).toBeTruthy();
    expect(button('Save to this device')).toBeTruthy();
  });

  it('says why after a failed Replace too', () => {
    setup({ deviceHasPlan: true, hash: '#s=geom-h|||', onSave: () => false });
    fireEvent.click(button('Save to this device'));
    fireEvent.click(button('Replace'));
    expect(screen.getByText(SAVE_ERROR)).toBeTruthy();
  });
});
