// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, fireEvent, cleanup } from '@testing-library/react';
import { CoursePicker } from './CoursePicker';

afterEach(cleanup);

const plan = { 9: [], 10: [], 11: [], 12: [] };

describe('CoursePicker while suspended (hidden under a shared plan)', () => {
  it('drops the body scroll lock and restores it when resumed', () => {
    const props = { initialGrade: 9, plan, onAdd: vi.fn(), onClose: vi.fn() };
    const { rerender } = render(<CoursePicker {...props} />);
    expect(document.body.style.overflow).toBe('hidden');
    rerender(<CoursePicker {...props} suspended />);
    expect(document.body.style.overflow).toBe('');
    rerender(<CoursePicker {...props} suspended={false} />);
    expect(document.body.style.overflow).toBe('hidden');
  });

  it('ignores Escape while suspended', () => {
    const onClose = vi.fn();
    render(<CoursePicker initialGrade={9} plan={plan} onAdd={vi.fn()} onClose={onClose} suspended />);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
  });
});
