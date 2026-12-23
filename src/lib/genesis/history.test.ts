import { describe, expect, it } from 'vitest';
import { parseGenesis } from './report-card';
import type { PageText } from './schedule';

const at = (x: number, y: number, text: string, page = 1): PageText => ({ page, x, y, text });
const block = (y: number, grade: string, name: string, final: string, earned: string, page = 1) => [
  at(31, y, `Grade ${grade}`, page), at(35, y + 14, '2025-26', page),
  at(123, y - 1, 'Montclair High School', page), at(127, y + 13, name, page), at(459, y + 7, final, page),
  at(525, y - 14, 'Attempted', page), at(537, y - 2, '5.00', page), at(532, y + 13, 'Earned', page), at(538, y + 25, earned, page),
];

describe('parseGenesis on a printed course history', () => {
  it('reads high school years on every page, past the menu printed over them', () => {
    const items = [
      at(166, 214, 'Example, Sam'), at(124, 254, 'Course'),
      ...block(307, '09', 'GEOMETRY H', '94', '5.00'),
      ...block(640, '08', 'ALGEBRA I', '90', '0.00'),
      ...block(96, '10', 'BIOLOGY H', '55', '0.00', 2),
      // The site's menu and bottom bar land on top of the table.
      at(78, 303, 'Conduct'), at(78, 320, 'Fees And Fines'), at(19, 652, 'Current Grades'), at(152, 652, 'Grade History'),
      at(409, 283, 'Transcript Totals', 3), at(525, 269, 'Attempted', 3), at(537, 281, '10.00', 3),
    ];
    expect(parseGenesis(items.reverse())).toEqual({
      kind: 'history',
      courses: expect.arrayContaining([
        { grade: 9, name: 'GEOMETRY H', final: 94, earned: true },
        { grade: 10, name: 'BIOLOGY H', final: 55, earned: false },
      ]),
    });
  });

  it('gives an empty list when every row is from before high school', () => {
    expect(parseGenesis(block(307, '07', 'SCIENCE 7', '95', '0.00'))).toEqual({ kind: 'history', courses: [] });
  });
});
