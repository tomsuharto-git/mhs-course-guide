// The entry rules in the Program of Studies (2026-27) as data, so Review can check them against
// a plan instead of repeating them. Grades are percentages: A is 90, B 80, C 70, except where the
// guide prints a number (English 10 H: "A or B (87+)"). Update with the catalog each year.

/** One need, met by any one of these courses. The value is the lowest grade, or null if none is stated. */
export interface GradeNeed {
  any: Record<string, number | null>;
  /** What to call it when none of the courses is in the plan (a middle school course). */
  called?: string;
}

export interface EntryNeeds {
  grades?: GradeNeed[];
  /** Has to be taken in the same year, or earlier. */
  alongside?: { any: string[]; called?: string };
  /** What someone has to give or do: a recommendation, an audition. */
  ask?: string;
}

const TEACHER = 'a teacher recommendation';
const CST = 'a Child Study Team recommendation';
const need = (any: Record<string, number | null>, called?: string): GradeNeed => ({ any, called });
const alg2h = (min: number) => need({ 'alg-2-h': min, 'alg-2-trig-h': min });

/** Every course whose rule we've read. An empty entry means the order of the plan covers it. */
const NEEDS: Record<string, EntryNeeds | ((grade: number) => EntryNeeds | undefined)> = {
  // English
  'eng-10': {},
  'eng-10-h': { grades: [need({ 'world-lit-h': 87 })], ask: TEACHER },
  'eng-11-h': { grades: [need({ 'eng-10-h': 80, 'eng-10': 80 })], ask: TEACHER },
  'ap-eng-lang': { grades: [need({ 'eng-10-h': 80 })], ask: TEACHER },
  'ap-eng-lit': { grades: [need({ 'eng-11-h': 80, 'ap-eng-lang': null })], ask: TEACHER },
  'eng-10-r': { ask: CST },
  'eng-11-r': { ask: CST },
  'eng-12-r': { ask: CST },
  'journalism-1': {},
  // Math
  'geom-h': { grades: [need({ 'alg-1-h': 95 })] },
  'alg-2-trig-h': {
    grades: [need({ 'geom-h': 90 })],
    ask: '90 or higher in Algebra B Accelerated, a middle school course',
  },
  'alg-2-h': { grades: [need({ 'geom-h': 75, geom: 90 }), need({ 'alg-1': 85, 'alg-1-h': 85 }, 'Algebra I or Algebra B')] },
  'ap-precalc-calc': { grades: [need({ 'alg-2-trig-h': 85 })] },
  'precalc-h': { grades: [need({ 'alg-2-h': 85, 'alg-2-trig-h': 75 })] },
  'ap-precalc': { grades: [need({ 'alg-2-h': 90, 'alg-2-trig-h': 80 })] },
  'ap-calc-bc': { grades: [need({ 'ap-precalc-calc': 88, 'ap-calc-ab': 87 })] },
  'ap-calc-ab': { grades: [need({ 'ap-precalc-calc': 80, 'precalc-h': 90, 'ap-precalc': 80 })] },
  'calc-h': {
    grades: [need({ 'precalc-h': 75, 'ap-precalc-calc': null, 'ap-precalc': null })],
    ask: 'to show skill in solving equations',
  },
  'calc-3-hh': { grades: [need({ 'ap-calc-bc': 90 })] },
  'ap-stats': (grade) => ({
    grades: [need({ 'alg-2-h': 80, 'alg-2-trig-h': 75, 'precalc-h': 80 })],
    ...(grade === 11 && { alongside: { any: ANOTHER_MATH, called: 'another math class' } }),
  }),
  'prob-stats-h': { grades: [need({ 'alg-2-h': 75, 'precalc-h': 75, 'alg-2': 95, precalc: 95 })] },
  'geom-r': { ask: CST },
  'alg-2-r': { ask: CST },
  'applied-math': { ask: CST },
  // Science
  'geosci-h': {
    grades: [need({ 'bio-h': 80 }), need({ 'alg-1-h': 90, geom: 90, 'geom-h': 80, 'alg-2-h': 70, 'alg-2-trig-h': 70 })],
  },
  // The guide states the rule for sophomores and juniors only.
  'chem-h': (grade) =>
    grade === 10
      ? {
          grades: [need({ 'bio-h': 90 }), need({ 'geom-h': 90, 'alg-2-h': 80, 'alg-2-trig-h': 80 })],
          ask: 'recommendations from the Math and Biology teachers',
        }
      : grade === 11
        ? {
            grades: [need({ 'geosci-h': 80 }), need({ 'geom-h': 90, 'alg-2-h': 80, 'alg-2-trig-h': 80 })],
            alongside: { any: ['alg-2-h', 'alg-2-trig-h'] },
            ask: 'recommendations from the Math and Geoscience teachers',
          }
        : undefined,
  chem: { grades: [need({ geosci: 70, 'geosci-h': 70 }), need({ 'bio-h': 70 }), need({ 'alg-1': 70, 'alg-1-h': 70 }, 'Algebra I')] },
  'physics-h': {
    grades: [alg2h(80), need({ 'geom-h': 80 })],
    alongside: { any: ['ap-precalc-calc', 'precalc-h'] },
  },
  physics: { grades: [need({ 'alg-2': 80, 'alg-2-h': 80, 'alg-2-trig-h': 80 })] },
  'ap-bio': { grades: [need({ 'bio-h': 80 }), need({ 'chem-h': 80 })] },
  'ap-chem': { grades: [need({ 'chem-h': 80 }), alg2h(80)] },
  'ap-enviro': {
    grades: [
      need({ 'chem-h': 70 }),
      need({ 'bio-h': 80 }),
      alg2h(80),
      need({ 'us-hist-2': 80, 'us-hist-2-h': 80, 'ap-us-hist': 80 }),
    ],
  },
  'ap-physics-1': {
    grades: [need({ 'chem-h': 80, 'physics-h': 80 }), alg2h(91)],
    alongside: { any: ['ap-precalc-calc', 'ap-calc-ab', 'ap-calc-bc'] },
  },
  'ap-physics-2': { grades: [need({ 'ap-physics-1': 80 })] },
  'ap-physics-c1': { grades: [need({ 'ap-precalc-calc': 92, 'ap-calc-ab': 85, 'ap-calc-bc': 85 })] },
  'ap-physics-c2': {
    grades: [need({ 'ap-physics-c1': 80, 'ap-physics-1': null }), need({ 'ap-calc-ab': 80, 'ap-calc-bc': 80, 'calc-3-hh': 80 })],
    alongside: { any: ['ap-calc-bc', 'calc-3-hh'] },
    ask: "the Physics teacher's recommendation, if it follows AP Physics 1 instead of AP Physics C Part I",
  },
  'anatomy-h': { grades: [need({ 'bio-h': 80 }), need({ 'chem-h': 80, chem: 80 })] },
  'enviro-h': { grades: [need({ 'bio-h': 80 }), need({ 'chem-h': 80, chem: 80 })] },
  enviro: { grades: [need({ 'bio-h': 70 }), need({ 'chem-h': 70, chem: 70 })] },
  bioethics: { grades: [need({ 'bio-h': 70 }), need({ 'chem-h': 70, chem: 70 })] },
  'marine-bio': { grades: [need({ 'bio-h': 70 }), need({ 'chem-h': 70, chem: 80 })] },
  'forensic-sci': { grades: [need({ 'bio-h': 70 }), need({ 'chem-h': 70, chem: 80 })] },
  astronomy: { grades: [need({ 'geosci-h': 70, 'chem-h': 70, geosci: 80, chem: 80 })] },
  // Social Studies
  'us-hist-2-h': {
    grades: [need({ 'us-hist-1-h': 80, 'us-hist-1-hh': 80 })],
    ask: 'a teacher recommendation, and an A or B on the midterm and final exams',
  },
  'ap-us-hist': {},
  'holocaust-genocide': {},
  // World Languages
  'spanish-2-h': {},
  'spanish-4-h': { grades: [need({ 'spanish-3-h': 80 })] },
  'ap-spanish-5': { grades: [need({ 'spanish-4-h': 85 })], ask: TEACHER },
  'ap-spanish-6': { grades: [need({ 'ap-spanish-5': 80 })], ask: TEACHER },
  'spanish-6-hh-cinema': {},
  'french-2-h': {},
  'french-3-h': {},
  'french-4-h': { grades: [need({ 'french-3-h': 80 })] },
  'ap-french-5': { grades: [need({ 'french-4-h': 85 })], ask: TEACHER },
  'french-6-hh': { grades: [need({ 'ap-french-5': 85 })], ask: TEACHER },
  // Arts
  'art-1-h': { ask: 'a portfolio review' },
  'ap-art-design': {},
  'senior-portfolio-h': {},
  'ap-art-history': { grades: [need({ 'global-studies-h': null, 'global-studies-r': null }, 'Global Studies')] },
  'intermediate-dance': {},
  'advanced-dance': { ask: 'an audition in the spring' },
  'ap-music-theory': { ask: 'music performance experience or Music Theory I, with a teacher recommendation' },
  'intro-band': { ask: TEACHER },
  'band-h': { ask: 'music group experience or Introduction to Band' },
  'orchestra-h': { ask: 'music group experience on strings' },
  'choir-h': { ask: 'an audition' },
  'madrigal-choir-h': { ask: 'an audition' },
  // Career & Technical
  'ap-cs-a': { grades: [need({ 'alg-2-trig-h': 80, 'alg-2-h': 95 })] },
  'ap-cs-principles': { grades: [alg2h(80)] },
  'robotics-2-h': { grades: [need({ 'robotics-1': 80 })] },
  'arch-design-1': {},
  'arch-design-1-h': {},
  // Special Education
  'sped-study-skills': { ask: CST },
  'sped-skills-life-work': { ask: CST },
  'sped-work-study': { ask: `${CST}, and to be at least 16` },
  'sped-self-contained': { ask: 'placement through the IEP and Child Study Team' },
  'sped-cbi': { ask: 'an IEP team recommendation' },
};

// Juniors in AP Statistics "must concurrently take another math class".
const ANOTHER_MATH = [
  'alg-2', 'alg-2-h', 'alg-2-trig-h', 'precalc', 'precalc-h', 'ap-precalc', 'ap-precalc-calc',
  'calc-h', 'ap-calc-ab', 'ap-calc-bc', 'calc-3-hh', 'prob-stats-h',
];

/** The course's needs when it's taken in this grade. Undefined: we have no rule on file for it. */
export function entryNeedsOf(courseId: string, grade: number): EntryNeeds | undefined {
  const n = NEEDS[courseId];
  return typeof n === 'function' ? n(grade) : n;
}
