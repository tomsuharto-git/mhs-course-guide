// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { CustomCourseForm, validateCustomCourse } from './CustomCourseForm';

afterEach(cleanup);

const base = { name: 'Freshman Writing', credits: '5', level: 'academic' as const, term: 'full-year' as const };

describe('validateCustomCourse', () => {
  it('needs a name, and no more than 120 characters', () => {
    expect(validateCustomCourse({ ...base, name: '   ' }).errors?.name).toBe('Enter the course name.');
    expect(validateCustomCourse({ ...base, name: 'x'.repeat(121) }).errors?.name).toBe('Use 120 characters or fewer.');
    expect(validateCustomCourse({ ...base, name: 'x'.repeat(120) }).errors).toBeUndefined();
  });

  it('credits run 0.5 to 40 in steps of 0.5', () => {
    for (const bad of ['0.25', '0', '40.5', '', 'abc', '2.7']) {
      expect(validateCustomCourse({ ...base, credits: bad }).errors?.credits).toBeTruthy();
    }
    for (const good of ['0.5', '2.5', '5', '40']) {
      expect(validateCustomCourse({ ...base, credits: good }).errors).toBeUndefined();
    }
  });

  it('trims the name and returns numbers', () => {
    expect(validateCustomCourse({ ...base, name: '  Freshman Writing ', credits: '2.5', term: 's1' }).course).toEqual({
      name: 'Freshman Writing', credits: 2.5, level: 'academic', term: 's1',
    });
  });
});

describe('CustomCourseForm', () => {
  function setup(onAdd = vi.fn(() => true)) {
    const onCancel = vi.fn();
    render(<CustomCourseForm onAdd={onAdd} onCancel={onCancel} />);
    return { onAdd, onCancel };
  }
  const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Add course' }));

  it('defaults to 5 credits, Academic, Full year', () => {
    setup();
    expect((screen.getByLabelText('Credits') as HTMLInputElement).value).toBe('5');
    expect((screen.getByLabelText('Level') as HTMLSelectElement).value).toBe('academic');
    expect((screen.getByLabelText('Term') as HTMLSelectElement).value).toBe('full-year');
  });

  it('an empty name is refused, with a reason', () => {
    const { onAdd } = setup();
    submit();
    expect(screen.getByText('Enter the course name.')).toBeTruthy();
    expect(onAdd).not.toHaveBeenCalled();
  });

  it('0.25 credits is refused', () => {
    const { onAdd } = setup();
    fireEvent.change(screen.getByLabelText('Course name'), { target: { value: 'Freshman Writing' } });
    fireEvent.change(screen.getByLabelText('Credits'), { target: { value: '0.25' } });
    submit();
    expect(screen.getByText('Credits must be 0.5 to 40, in steps of 0.5.')).toBeTruthy();
    expect(onAdd).not.toHaveBeenCalled();
  });

  it('2.5 credits, Academic, Semester 1 is added and the form closes', () => {
    const { onAdd, onCancel } = setup();
    fireEvent.change(screen.getByLabelText('Course name'), { target: { value: 'Freshman Writing' } });
    fireEvent.change(screen.getByLabelText('Credits'), { target: { value: '2.5' } });
    fireEvent.change(screen.getByLabelText('Term'), { target: { value: 's1' } });
    submit();
    expect(onAdd).toHaveBeenCalledWith({ name: 'Freshman Writing', credits: 2.5, level: 'academic', term: 's1' });
    expect(onCancel).toHaveBeenCalled();
  });

  it('a refused add (the course limit) keeps the form open', () => {
    const { onCancel } = setup(vi.fn(() => false));
    fireEvent.change(screen.getByLabelText('Course name'), { target: { value: 'Freshman Writing' } });
    submit();
    expect(onCancel).not.toHaveBeenCalled();
    expect((screen.getByLabelText('Course name') as HTMLInputElement).value).toBe('Freshman Writing');
  });

  it("shows the plan's own refusal instead of crashing", () => {
    setup(vi.fn(() => { throw new RangeError('Unknown level'); }));
    fireEvent.change(screen.getByLabelText('Course name'), { target: { value: 'Freshman Writing' } });
    submit();
    expect(screen.getByRole('alert').textContent).toBe('Unknown level');
  });
});
