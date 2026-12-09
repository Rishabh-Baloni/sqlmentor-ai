import { conceptName } from '../content/bank';

export interface SessionLog {
  startedAt: number;
  concepts: Set<string>;
  demos: string[];
  attempts: { title: string; verdict: string; solved: boolean; assisted: boolean; verified: boolean }[];
  questions: { concept: string; correct: boolean }[];
}
export const newLog = (): SessionLog => ({ startedAt: Date.now(), concepts: new Set(), demos: [], attempts: [], questions: [] });
export const hasActivity = (l: SessionLog) => l.demos.length + l.attempts.length + l.questions.length > 0;

/** Deterministic session summary built from what actually happened. No model call, nothing invented. */
export function summarize(l: SessionLog): { title: string; summary: string; concepts: string[] } {
  const concepts = [...l.concepts].slice(0, 8);
  const solved = l.attempts.filter((a) => a.solved && !a.assisted).length;
  const assisted = l.attempts.filter((a) => a.solved && a.assisted).length;
  const failed = l.attempts.filter((a) => !a.solved).length;
  const parts: string[] = [];
  if (l.demos.length) parts.push(`Explored demos: ${[...new Set(l.demos)].join(', ')}.`);
  if (l.attempts.length) parts.push(`Submitted ${l.attempts.length} answers: ${solved} solved independently, ${assisted} solved with help, ${failed} not solved.`);
  if (l.questions.length) parts.push(`Checked understanding ${l.questions.length}x, ${l.questions.filter((q) => q.correct).length} correct.`);
  const title = concepts.length ? concepts.slice(0, 3).map(conceptName).join(', ') : 'Session';
  return { title, summary: parts.join(' ') || 'Short session.', concepts };
}
