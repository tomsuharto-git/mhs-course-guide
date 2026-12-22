// Test helper: a one-page schedule for a made-up student, laid out like the Genesis PDF
// (stored upside down with a rotation flag). Not used by the site.

const ROWS: [string, string, string][] = [
  ['1', 'GEOMETRY H', 'FY'],
  ['2', 'PHYSICAL EDUCATION  10', 'Q1'],
  ['2', 'HEALTH 10', 'Q2'],
  ['3', 'CHEMISTRY', 'FY'],
  ['4', 'LUNCH 10', 'FY'],
  ['5', 'POETRY WORKSHOP', 'S1'],
  ['6', 'ENGLISH 10 H', 'FY'],
];

export function samplePdf({ title = 'Student Schedule for Sam Example', date = '12/22/2026', rows = ROWS } = {}): File {
  const text: [number, number, string][] = [
    [187, 36, title],
    [283, 56, date],
    [36, 80, 'Your locker number is Z000.'],
  ];
  if (rows.length > 0) {
    for (const [name, x] of [['Per', 47], ['Course', 77], ['Sem', 307], ['Room', 397], ['Teacher', 444]] as const) text.push([x, 130, name]);
  }
  rows.forEach(([per, course, sem], i) => {
    const y = 144 + i * 14;
    text.push([444, y, 'Teacher, Pat'], [312, y, sem], [77, y, course], [53, y, per]);
  });
  // Page space, turned 180 degrees: (x, y from the top) lands at (612 - x, y).
  const content = text.map(([x, y, s]) => `BT /F1 9 Tf -1 0 0 -1 ${612 - x} ${y} Tm (${s}) Tj ET`).join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Rotate 180 /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => {
    const at = pdf.length;
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new File([pdf], 'parents.pdf', { type: 'application/pdf' });
}
