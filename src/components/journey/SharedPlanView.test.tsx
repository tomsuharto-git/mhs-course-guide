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

describe('SharedPlanView: Save as a new child', () => {
  const shared = () => decodeShareHash('#s=geom-h|||')!;

  it('signed out (no saveAsChild): no "Save as a new child"', () => {
    render(<SharedPlanView shared={shared()} deviceHasSavedPlan={() => false} onDiscard={vi.fn()} onSave={vi.fn(() => true)} />);
    expect(screen.queryByRole('button', { name: 'Save as a new child' })).toBeNull();
    expect(button('Save to this device')).toBeTruthy();
  });

  it('signed in: next to "Save to this device", it opens the supplied step with the plan; done closes the view', () => {
    const onDiscard = vi.fn();
    const onSave = vi.fn(() => true);
    const saveAsChild = vi.fn((plan, { onDone }: { onDone: () => void; onCancel: () => void }) => (
      <button type="button" onClick={onDone}>step for {JSON.stringify(plan)}</button>
    ));
    render(
      <SharedPlanView shared={shared()} deviceHasSavedPlan={() => false} onDiscard={onDiscard} onSave={onSave} saveAsChild={saveAsChild} />,
    );
    expect(button('Save to this device')).toBeTruthy();
    fireEvent.click(button('Save as a new child'));
    expect(saveAsChild).toHaveBeenLastCalledWith({ 9: ['geom-h'], 10: [], 11: [], 12: [] }, expect.anything());
    fireEvent.click(screen.getByRole('button', { name: /^step for/ }));
    expect(onDiscard).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();
  });

  it('is disabled until every ambiguous course is picked', () => {
    render(
      <SharedPlanView
        shared={decodeShareHash('#p=|1108||')!}
        deviceHasSavedPlan={() => false}
        onDiscard={vi.fn()}
        onSave={vi.fn(() => true)}
        saveAsChild={() => null}
      />,
    );
    expect((button('Save as a new child') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button('Journalism I'));
    expect((button('Save as a new child') as HTMLButtonElement).disabled).toBe(false);
  });
});
