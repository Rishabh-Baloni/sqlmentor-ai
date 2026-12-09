import { BANK, CONCEPT_NAMES } from '../content/bank';
import type { Difficulty, Exercise } from '../content/types';

export type Rng = () => number;
const PRACTICE_ROLES = new Set(['guided', 'independent', 'extra']);
export const practicePool = (bank: Exercise[] = BANK) => bank.filter((e) => PRACTICE_ROLES.has(e.role));

const tokens = (words: string[]) => words.flatMap((w) => w.toLowerCase().split(/[^a-z]+/)).filter((t) => t.length >= 3);

/** How well an exercise matches free-form concept words from the model. Deterministic, no AI. */
export function matchScore(e: Exercise, words: string[]): number {
  let score = 0;
  for (const t of tokens(words)) {
    for (const c of e.concepts) {
      if (c === t) score += 3;
      else if ((CONCEPT_NAMES[c] ?? '').toLowerCase().includes(t)) score += 2;
    }
    const area = (e.area ?? '').toLowerCase();
    if (area && (area.startsWith(t.slice(0, 4)) || t.startsWith(area.slice(0, 4)))) score += 2;
    if (`${e.title} ${e.prompt}`.toLowerCase().includes(t)) score += 1;
  }
  return score;
}

export interface PickOptions {
  concepts: string[];
  difficulty?: Difficulty;
  seen?: Set<string>;
  recent?: Set<string>;
  rng?: Rng;
  pool?: Exercise[];
}

/** Prefers unseen, not-recent, on-topic, right-difficulty exercises; random among the best. Null when nothing matches. */
export function pickExercise({ concepts, difficulty, seen = new Set(), recent = new Set(), rng = Math.random, pool = practicePool() }: PickOptions): Exercise | null {
  const scored = pool
    .map((e) => ({ e, s: matchScore(e, concepts) }))
    .filter((x) => x.s > 0 && !recent.has(x.e.id));
  if (!scored.length) return null;
  const rank = ({ e, s }: { e: Exercise; s: number }) => s + (seen.has(e.id) ? 0 : 4) + (difficulty && e.difficulty === difficulty ? 2 : 0);
  const best = Math.max(...scored.map(rank));
  const top = scored.filter((x) => rank(x) >= best - 1);
  return top[Math.floor(rng() * top.length)].e;
}

/** Last-resort fallback: any unseen practice exercise of the right difficulty. */
export function pickAny(opts: Omit<PickOptions, 'concepts'>): Exercise | null {
  const { pool = practicePool(), seen = new Set(), recent = new Set(), difficulty, rng = Math.random } = opts;
  const ok = pool.filter((e) => !recent.has(e.id) && (!difficulty || e.difficulty === difficulty));
  const fresh = ok.filter((e) => !seen.has(e.id));
  const from = fresh.length ? fresh : ok;
  return from.length ? from[Math.floor(rng() * from.length)] : null;
}
