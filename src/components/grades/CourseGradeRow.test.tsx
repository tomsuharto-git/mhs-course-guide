// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { CourseGradeRow, GRADE_ERROR, type GradeRowCourse } from './CourseGradeRow';
import type { GradingFields } from '@/lib/accounts/grades';
import type { GradeMap } from '@/lib/grades/grade-math';

afterEach(cleanup);

const DEFAULT: GradingFields = { countsInGpa: true, finalOverride: null, finished: false, quarterPeriod: null };

function setup(over: {
  course?: Partial<GradeRowCourse>;
  grades?: GradeMap;
  grading?: Partial<GradingFields>;
  inProgress?: boolean;
  lastChanged?: string | null;
  changedBy?: string | null;
} = {}) {
  const setGrade = vi.fn();
  const setGrading = vi.fn();
  const course: GradeRowCourse = {
    id: 'e1', name: 'Spanish II', credits: 5, level: 'academic', levelOverride: null, term: 's2',
    department: 'world-languages',
    ...over.course,
  };
  render(
    <CourseGradeRow
      course={course}
      grades={over.grades ?? {}}
      grading={{ ...DEFAULT, ...over.grading }}
      lastChanged={over.lastChanged ?? null}
      changedBy={over.changedBy ?? null}
      inProgress={over.inProgress ?? true}
      disabled={false}
      setGrade={setGrade}
      setGrading={setGrading}
    />,
  );
  return { setGrade, setGrading };
}

const input = (period: string) => screen.queryByRole('textbox', { name: `${period} grade for Spanish II` });

describe('CourseGradeRow', () => {
  it('a semester 2 course shows MP3 and MP4 inputs only', () => {
    setup();
    expect(input('MP1')).toBeNull();
    expect(input('MP2')).toBeNull();
    expect(input('MP3')).toBeTruthy();
    expect(input('MP4')).toBeTruthy();
  });

  it('typing 91.5 and leaving the box saves it', () => {
    const { setGrade } = setup();
    fireEvent.change(input('MP3')!, { target: { value: '91.5' } });
    fireEvent.blur(input('MP3')!);
    expect(setGrade).toHaveBeenCalledWith('e1', 'MP3', 91.5);
  });

  it('takes a letter, shows it back, and shows the final as a letter only', () => {
    const { setGrade } = setup({ grades: { MP4: 'B' } });
    fireEvent.change(input('MP3')!, { target: { value: 'b' } });
    fireEvent.blur(input('MP3')!);
    expect(setGrade).toHaveBeenCalledWith('e1', 'MP3', 'B');
    expect((input('MP4') as HTMLInputElement).value).toBe('B');
    expect(screen.getByText('B')).toBeTruthy();
    // A number-only keypad would make letters impossible on a phone.
    expect(input('MP3')!.getAttribute('inputmode')).toBeNull();
  });

  it('Enter saves too, once', () => {
    const { setGrade } = setup();
    fireEvent.change(input('MP4')!, { target: { value: '88' } });
    fireEvent.keyDown(input('MP4')!, { key: 'Enter' });
    expect(setGrade).toHaveBeenCalledWith('e1', 'MP4', 88);
    expect(setGrade).toHaveBeenCalledTimes(1);
  });

  it('101 keeps the text, shows the error and saves nothing', () => {
    const { setGrade } = setup();
    fireEvent.change(input('MP3')!, { target: { value: '101' } });
    fireEvent.blur(input('MP3')!);
    expect(setGrade).not.toHaveBeenCalled();
    expect(screen.getByText(GRADE_ERROR)).toBeTruthy();
    expect((input('MP3') as HTMLInputElement).value).toBe('101');
    expect(GRADE_ERROR).toBe('Enter 0 to 100, or A, B, C, D or F.');
  });

  it('clearing a stored grade clears that period', () => {
    const { setGrade } = setup({ grades: { MP3: 90 } });
    expect((input('MP3') as HTMLInputElement).value).toBe('90');
    fireEvent.change(input('MP3')!, { target: { value: '' } });
    fireEvent.blur(input('MP3')!);
    expect(setGrade).toHaveBeenCalledWith('e1', 'MP3', null);
  });

  it('leaving an unchanged box saves nothing', () => {
    const { setGrade } = setup({ grades: { MP3: 90 } });
    fireEvent.blur(input('MP3')!);
    fireEvent.blur(input('MP4')!);
    expect(setGrade).not.toHaveBeenCalled();
  });

  it('a quarter course with no period shows the picker and no inputs', () => {
    const { setGrading } = setup({ course: { term: 'quarter' } });
    for (const p of ['MP1', 'MP2', 'MP3', 'MP4']) expect(input(p)).toBeNull();
    const picker = screen.getByRole('combobox', { name: 'Marking period for Spanish II' });
    fireEvent.change(picker, { target: { value: 'MP2' } });
    expect(setGrading).toHaveBeenCalledWith('e1', { quarterPeriod: 'MP2' });
  });

  it('a quarter course with a period shows that one input', () => {
    setup({ course: { term: 'quarter' }, grading: { quarterPeriod: 'MP2' }, grades: { MP2: 77 } });
    expect((input('MP2') as HTMLInputElement).value).toBe('77');
    expect(input('MP1')).toBeNull();
  });

  it('a quarter course\'s period can be changed after it was picked', () => {
    const { setGrading } = setup({ course: { term: 'quarter' }, grading: { quarterPeriod: 'MP2' }, grades: { MP2: 77 } });
    const picker = screen.getByRole('combobox', { name: 'Marking period for Spanish II' }) as HTMLSelectElement;
    expect(picker.value).toBe('MP2');
    expect(screen.queryByRole('option', { name: 'Pick one' })).toBeNull();
    fireEvent.change(picker, { target: { value: 'MP3' } });
    expect(setGrading).toHaveBeenCalledWith('e1', { quarterPeriod: 'MP3' });
  });

  it('after a period change the old period\'s grade is hidden and not counted', () => {
    setup({ course: { term: 'quarter' }, grading: { quarterPeriod: 'MP3' }, grades: { MP2: 77 } });
    expect(input('MP2')).toBeNull();
    expect((input('MP3') as HTMLInputElement).value).toBe('');
    expect(screen.getByText('—')).toBeTruthy();
  });

  it('periods the term does not have are blank cells, not placeholders', () => {
    setup();
    const row = screen.getByText('Spanish II').closest('li')!;
    expect(row.querySelectorAll('span[aria-hidden]').length).toBe(2);
    for (const cell of row.querySelectorAll('span[aria-hidden]')) expect(cell.textContent).toBe('');
  });

  it('closing More keeps a bad Genesis value with its error', () => {
    const { setGrading } = setup();
    const more = screen.getByRole('button', { name: /More/ });
    fireEvent.click(more);
    const box = screen.getByRole('textbox', { name: 'Final grade from Genesis for Spanish II' });
    fireEvent.change(box, { target: { value: '150' } });
    fireEvent.blur(box);
    fireEvent.click(more);
    expect(screen.queryByRole('textbox', { name: 'Final grade from Genesis for Spanish II' })).toBeNull();
    expect(screen.getByText(GRADE_ERROR)).toBeTruthy();
    fireEvent.click(more);
    expect((screen.getByRole('textbox', { name: 'Final grade from Genesis for Spanish II' }) as HTMLInputElement).value).toBe('150');
    expect(setGrading).not.toHaveBeenCalled();
  });

  it('stored grades in periods the term does not have are not shown', () => {
    setup({ grades: { MP1: 55, MP3: 90 } });
    expect(input('MP1')).toBeNull();
    expect(screen.queryByDisplayValue('55')).toBeNull();
    // and don't count: the final is MP3 alone
    expect(screen.getByText('90 A')).toBeTruthy();
  });

  it('shows the final grade, or a dash', () => {
    setup();
    expect(screen.getByText('—')).toBeTruthy();
  });

  it('the switches and the Genesis box name their course, and keep their visible words', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: /More/ }));
    expect(screen.getByText('Counts toward GPA')).toBeTruthy();
    expect(screen.getByText('Mark finished')).toBeTruthy();
    expect(screen.getByText('Type the final grade from Genesis')).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Counts toward GPA: Spanish II' })).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Mark finished: Spanish II' })).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Final grade from Genesis for Spanish II' })).toBeTruthy();
  });

  it('a typed-in final shows "from Genesis"', () => {
    setup({ grades: { MP3: 70 }, grading: { finalOverride: 90.2 } });
    expect(screen.getByText('90.2 A')).toBeTruthy();
    expect(screen.getByText('from Genesis')).toBeTruthy();
  });

  it('the GPA switch sets counts toward GPA', () => {
    const { setGrading } = setup();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Counts toward GPA: Spanish II' }));
    expect(setGrading).toHaveBeenCalledWith('e1', { countsInGpa: false });
  });

  it('More: final override (validated, empty clears) and Mark finished', () => {
    const { setGrading } = setup({ grading: { finalOverride: 85 } });
    fireEvent.click(screen.getByRole('button', { name: /More/ }));
    const box = screen.getByRole('textbox', { name: 'Final grade from Genesis for Spanish II' });
    fireEvent.change(box, { target: { value: 'abc' } });
    fireEvent.blur(box);
    expect(setGrading).not.toHaveBeenCalled();
    expect(screen.getByText(GRADE_ERROR)).toBeTruthy();
    fireEvent.change(box, { target: { value: '' } });
    fireEvent.blur(box);
    expect(setGrading).toHaveBeenCalledWith('e1', { finalOverride: null });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Mark finished: Spanish II' }));
    expect(setGrading).toHaveBeenCalledWith('e1', { finished: true });
  });

  it('a Completed year has no Mark finished', () => {
    setup({ inProgress: false });
    fireEvent.click(screen.getByRole('button', { name: /More/ }));
    expect(screen.queryByRole('checkbox', { name: 'Mark finished: Spanish II' })).toBeNull();
  });

  it('shows who made the latest change after "Last changed"', () => {
    setup({ lastChanged: new Date().toISOString(), changedBy: 'by Jane' });
    expect(screen.getByText('Last changed just now by Jane')).toBeTruthy();
  });

  it('shows just the time when nobody is recorded', () => {
    setup({ lastChanged: new Date().toISOString(), changedBy: null });
    expect(screen.getByText('Last changed just now')).toBeTruthy();
  });
});
