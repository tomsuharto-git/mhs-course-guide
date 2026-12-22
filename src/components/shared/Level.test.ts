import { expect, it } from 'vitest';
import { allCourses } from '@/data/courses';
import { levelNote } from './Level';

it('says the level only when the name does not', () => {
  expect(levelNote({ name: 'Geometry Honors', level: 'honors' })).toBeNull();
  expect(levelNote({ name: 'Biology H', level: 'honors' })).toBeNull();
  expect(levelNote({ name: 'AP Biology', level: 'ap' })).toBeNull();
  expect(levelNote({ name: 'U.S. History I HH', level: 'high-honors' })).toBeNull();
  expect(levelNote({ name: 'Algebra I', level: 'academic' })).toBeNull();
  expect(levelNote({ name: 'Algebra I', level: 'resource' })).toBe('Resource');
  expect(levelNote({ name: 'Yearbook', level: 'honors' })).toBe('Honors');
});

it('two catalog courses with the same name and different levels can be told apart', () => {
  const seen = new Map<string, string>();
  const clashes: string[] = [];
  for (const c of allCourses) {
    const shown = `${c.name}|${levelNote(c) ?? ''}`;
    const other = seen.get(shown);
    if (other && other !== c.level) clashes.push(shown);
    seen.set(shown, c.level);
  }
  expect(clashes).toEqual([]);
});
