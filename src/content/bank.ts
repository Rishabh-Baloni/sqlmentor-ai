import raw from './bank.json';
import extra from './bank-extra.json';
import ported from './bank-ported.json';
import type { Exercise } from './types';

type RawExercise = Omit<Exercise, 'source' | 'verified'> & { family?: string | null };

const mark = (list: unknown): Exercise[] =>
  (list as RawExercise[]).map((e) => ({ ...e, source: 'bank' as const, verified: true }));

/**
 * Hand-authored, verified exercises: the original 174 (previous SQLMentor project), the newly authored set
 * (scripts/author, checked on the real engine by `npm run content:build`) and the 8 ported diagnostic exercises.
 */
export const BANK: Exercise[] = [...mark(raw.exercises), ...mark(extra.exercises), ...mark(ported.exercises)];

export const CONCEPT_NAMES: Record<string, string> = { ...raw.concepts, ...extra.concepts };

const index = new Map(BANK.map((e) => [e.id, e]));
export const byId = (id: string): Exercise | undefined => index.get(id);
export const conceptName = (id: string) => CONCEPT_NAMES[id] ?? id;
