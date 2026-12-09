import type { CompareRules } from '../grading/compare';

/** Values as authored. Bank exercises contain no integers beyond 2^53. */
export type AuthoredCell = number | string | null;

export interface Table {
  name: string;
  columns: { name: string; type: 'INTEGER' | 'REAL' | 'TEXT'; primaryKey?: boolean; notNull?: boolean }[];
  indexes?: string[];
}
export type TableData = Record<string, AuthoredCell[][]>;

export interface Dataset {
  id: string;
  label: string;
  tags: string[];
  data: TableData;
  expected: AuthoredCell[][];
  hint?: string;
}

export type Difficulty = 'easy' | 'medium' | 'hard';

/**
 * One exercise. `verified` is true only for the hand-authored bank (carried over from the
 * previous project, where every reference was executed against every dataset).
 * Generated exercises are verified:false ("experimental") unless an independent check says otherwise.
 */
export interface Exercise {
  id: string;
  title: string;
  prompt: string;
  difficulty: Difficulty;
  area: string | null;
  /** Bank role. 'interview' is reserved for mock interviews. */
  role: 'guided' | 'independent' | 'mastery' | 'review' | 'extra' | 'interview' | 'generated';
  concepts: string[];
  hints: string[];
  explanation: string;
  rules: string[];
  tables: Table[];
  columns: string[];
  compare: CompareRules;
  /** The first dataset is the visible sample; the rest are hidden grading data. */
  datasets: [Dataset, ...Dataset[]];
  reference: string;
  alternatives: string[];
  source: 'bank' | 'generated';
  /** Set for deterministic pattern instances: reference and alternative agree and wrong answers are rejected on every dataset. */
  pattern?: string;
  verified: boolean;
}
