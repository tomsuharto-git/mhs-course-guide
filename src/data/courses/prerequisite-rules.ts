// What `prerequisites` can't say. There, any one listed course is enough; these come from the
// same "Prerequisites" lines in the Program of Studies (2026–27).

/** Every group must be met; within a group, any one course is enough. */
export const NEEDS_ALL: Record<string, string[][]> = {
  'alg-2': [['geom', 'geom-h']],
  'ap-bio': [['bio-h'], ['chem-h']],
  'ap-chem': [['chem-h'], ['alg-2-h', 'alg-2-trig-h']],
  'ap-enviro': [
    ['bio-h'],
    ['chem-h'],
    ['alg-2-h', 'alg-2-trig-h'],
    ['us-hist-2', 'us-hist-2-h', 'ap-us-hist'],
  ],
  'ap-physics-1': [['chem-h', 'physics-h'], ['alg-2-h', 'alg-2-trig-h']],
  'ap-physics-c2': [['ap-physics-c1', 'ap-physics-1'], ['ap-calc-ab', 'ap-calc-bc', 'calc-3-hh']],
  'enviro-h': [['bio-h'], ['chem-h', 'chem']],
  enviro: [['bio-h'], ['chem-h', 'chem']],
  'anatomy-h': [['bio-h'], ['chem-h', 'chem']],
  bioethics: [['bio-h'], ['chem-h', 'chem']],
  'forensic-sci': [['bio-h'], ['chem-h', 'chem']],
  'marine-bio': [['bio-h'], ['chem-h', 'chem']],
  astronomy: [['geosci', 'geosci-h', 'chem', 'chem-h']],
  'physics-h': [['alg-2-h', 'alg-2-trig-h']],
  physics: [['alg-2', 'alg-2-h', 'alg-2-trig-h']],
  chem: [['bio-h'], ['geosci', 'geosci-h']],
  'acting-3': [['acting-1'], ['acting-2']],
  'journalism-1': [['world-lit-h'], ['eng-10', 'eng-10-h']],
};

/** Ruled out once one of `after` has been taken, unless one of `unless` has too. */
export const NOT_AFTER: Record<string, { after: string[]; unless?: string[] }> = {
  // "Students who take Calculus H are not eligible to take AP Calculus AB."
  'ap-calc-ab': { after: ['calc-h'] },
  // From high school Algebra I it takes Geometry Honors, or Algebra I Honors with Geometry.
  'alg-2-h': { after: ['alg-1'], unless: ['geom-h', 'alg-1-h'] },
};
