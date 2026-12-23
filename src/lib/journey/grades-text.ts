/** "10th to 12th grade", "11th and 12th grade", "12th grade", "9th, 11th and 12th grade". */
export function gradesText(grades: readonly number[]): string {
  const sorted = [...grades].sort((a, b) => a - b);
  const run = sorted.every((g, i) => i === 0 || g === sorted[i - 1] + 1);
  const words = sorted.map((g) => `${g}th`);
  if (run && words.length > 2) return `${words[0]} to ${words[words.length - 1]} grade`;
  return `${words.join(', ').replace(/, (?=\S+$)/, ' and ')} grade`;
}
