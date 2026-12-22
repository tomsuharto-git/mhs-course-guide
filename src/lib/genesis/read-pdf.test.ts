import { describe, expect, it } from 'vitest';
import { readPdf } from './read-pdf';
import { parseSchedule } from './schedule';
import { samplePdf } from './sample-pdf';

// Runs the real pdf.js on a made-up schedule stored upside down, the way Genesis makes them.
describe('readPdf', () => {
  it('reads a page stored upside down', async () => {
    const items = await readPdf(samplePdf());
    expect(parseSchedule(items)).toEqual({
      kind: 'schedule',
      yearEnd: 2027,
      courses: [
        { name: 'GEOMETRY H', term: 'FY' },
        { name: 'PHYSICAL EDUCATION 10', term: 'Q1' },
        { name: 'HEALTH 10', term: 'Q2' },
        { name: 'CHEMISTRY', term: 'FY' },
        { name: 'LUNCH 10', term: 'FY' },
        { name: 'POETRY WORKSHOP', term: 'S1' },
        { name: 'ENGLISH 10 H', term: 'FY' },
      ],
    });
  });

  it('refuses a file that is not a PDF', async () => {
    await expect(readPdf(new File(['not a pdf'], 'parents.pdf'))).rejects.toThrow();
  });
});
