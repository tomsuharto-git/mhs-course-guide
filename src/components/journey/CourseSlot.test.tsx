// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { getCourseById } from '@/data/courses';
import { CourseSlot, CONFIRMED_REMOVE_WINDOW_MS } from './CourseSlot';

const geom = getCourseById('geom-h')!;
const remove = () => fireEvent.click(screen.getByRole('button', { name: `Remove ${geom.name}` }));

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('CourseSlot', () => {
  it('signed out: no lock, one tap removes', () => {
    const onRemove = vi.fn();
    render(<CourseSlot course={geom} onRemove={onRemove} />);
    expect(screen.queryByRole('button', { name: /^Confirmed/ })).toBeNull();
    expect(screen.queryByText('Taking it at Honors level')).toBeNull();
    remove();
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it('the lock is a toggle labelled Confirmed, named for its course', () => {
    const toggle = vi.fn();
    const { rerender } = render(<CourseSlot course={geom} onRemove={() => {}} onToggleConfirmed={toggle} />);
    const lock = screen.getByRole('button', { name: `Confirmed: ${geom.name}` });
    expect(lock.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(lock);
    expect(toggle).toHaveBeenCalledTimes(1);
    rerender(<CourseSlot course={geom} onRemove={() => {}} onToggleConfirmed={toggle} confirmed />);
    expect(screen.getByRole('button', { name: `Confirmed: ${geom.name}` }).getAttribute('aria-pressed')).toBe('true');
  });

  it('a Confirmed course takes two taps to remove', () => {
    const onRemove = vi.fn();
    render(<CourseSlot course={geom} onRemove={onRemove} onToggleConfirmed={() => {}} confirmed />);
    remove();
    expect(onRemove).not.toHaveBeenCalled();
    expect(screen.getByText('Confirmed. Tap again to remove.')).toBeTruthy();
    remove();
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it('the prompt lasts 4 seconds; after that the first tap only asks again', () => {
    const onRemove = vi.fn();
    render(<CourseSlot course={geom} onRemove={onRemove} onToggleConfirmed={() => {}} confirmed />);
    remove();
    act(() => void vi.advanceTimersByTime(CONFIRMED_REMOVE_WINDOW_MS - 1));
    expect(screen.getByText('Confirmed. Tap again to remove.')).toBeTruthy();
    act(() => void vi.advanceTimersByTime(1));
    expect(screen.queryByText('Confirmed. Tap again to remove.')).toBeNull();
    remove();
    expect(onRemove).not.toHaveBeenCalled();
    expect(CONFIRMED_REMOVE_WINDOW_MS).toBe(4000);
  });

  it('Honors by contract: the checkbox sets it and the slot says so', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <CourseSlot course={geom} honorsByContract={{ checked: false, onChange }} />,
    );
    expect(screen.queryByText('Honors (contract)')).toBeNull();
    fireEvent.click(screen.getByLabelText('Taking it at Honors level'));
    expect(onChange).toHaveBeenCalledWith(true);
    rerender(<CourseSlot course={geom} honorsByContract={{ checked: true, onChange }} />);
    expect(screen.getByText('Honors (contract)')).toBeTruthy();
  });
});

describe('CourseSlot with grades', () => {
  const question = 'This course has grades. Remove it and its grades?';

  it('asks before removing; Keep changes nothing', () => {
    const onRemove = vi.fn();
    render(<CourseSlot course={geom} onRemove={onRemove} hasGrades />);
    remove();
    expect(onRemove).not.toHaveBeenCalled();
    expect(screen.getByText(question)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Keep' }));
    expect(onRemove).not.toHaveBeenCalled();
    expect(screen.queryByText(question)).toBeNull();
    // The question doesn't time out on its own, and a second tap of the x doesn't skip it.
    remove();
    act(() => void vi.advanceTimersByTime(CONFIRMED_REMOVE_WINDOW_MS * 2));
    expect(screen.getByText(question)).toBeTruthy();
    remove();
    expect(onRemove).not.toHaveBeenCalled();
  });

  it('only Remove deletes it', () => {
    const onRemove = vi.fn();
    render(<CourseSlot course={geom} onRemove={onRemove} hasGrades />);
    remove();
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(question)).toBeNull();
  });

  it('a Confirmed course with grades asks the grades question, once', () => {
    const onRemove = vi.fn();
    render(<CourseSlot course={geom} onRemove={onRemove} onToggleConfirmed={() => {}} confirmed hasGrades />);
    remove();
    expect(screen.getByText(question)).toBeTruthy();
    expect(screen.queryByText('Confirmed. Tap again to remove.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it('a question open when hasGrades turns false closes, and does not come back without a tap', () => {
    const onRemove = vi.fn();
    const { rerender } = render(<CourseSlot course={geom} onRemove={onRemove} hasGrades />);
    remove();
    expect(screen.getByText(question)).toBeTruthy();
    rerender(<CourseSlot course={geom} onRemove={onRemove} hasGrades={false} />);
    expect(screen.queryByText(question)).toBeNull();
    rerender(<CourseSlot course={geom} onRemove={onRemove} hasGrades />);
    expect(screen.queryByText(question)).toBeNull();
    expect(onRemove).not.toHaveBeenCalled();
  });

  it('without hasGrades nothing asks', () => {
    const onRemove = vi.fn();
    render(<CourseSlot course={geom} onRemove={onRemove} />);
    remove();
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(question)).toBeNull();
  });
});

describe('CourseSlot with a course the catalog no longer has', () => {
  const base = { ...geom, id: 'retired-x', name: 'Old Course' };

  it('an unknown department renders as Other instead of crashing', () => {
    const odd = { ...base, department: 'robotics' as unknown as typeof geom.department };
    render(<CourseSlot course={odd} onRemove={() => {}} />);
    expect(screen.getByText('Old Course')).toBeTruthy();
  });

  it('a retired course has no link to a course page that no longer exists', () => {
    render(<CourseSlot course={base} onRemove={() => {}} />);
    expect(screen.getByText('Old Course').closest('a')).toBeNull();
    cleanup();
    render(<CourseSlot course={geom} onRemove={() => {}} />);
    expect(screen.getByText(geom.name).closest('a')?.getAttribute('href')).toBe('/courses/geom-h');
  });
});
