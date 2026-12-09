import type { EvaluationReport } from '../grading/evaluate';
import type { AppState } from '../ai/prompt';

export type Assist = 'hint' | 'concept' | 'walkthrough' | 'explain_error';

/** Marker so the UI can render app events as quiet chips instead of chat bubbles. */
export const EVENT_PREFIX = '[app-event] ';
export const isEvent = (t: string) => t.startsWith(EVENT_PREFIX);
export const eventLabel = (t: string) => t.slice(EVENT_PREFIX.length).split('\n')[0];

/** The model only ever sees verdicts and feedback lines the checker produced, never hidden data or references. */
export function evaluationForModel(r: EvaluationReport): NonNullable<AppState['evaluation']> {
  const first = r.datasets[0];
  return {
    verdict: r.verdict, passed: r.passed, total: r.total,
    // The checker's "Possible cause" is a canned hint for the exercise, not a diagnosis of THIS query: label it so the model does not over-trust it.
    feedback: r.feedback.filter(Boolean).map((f) => (/^possible cause/i.test(f) ? `Generic exercise hint (may NOT apply to this query): ${f.replace(/^possible cause:\s*/i, '')}` : f)).slice(0, 6),
    sampleMismatch: first?.mismatch ? JSON.stringify(first.mismatch.type === 'rows' ? { type: 'rows', missing: first.mismatch.missing.slice(0, 5), extra: first.mismatch.extra.slice(0, 5) } : first.mismatch, (_k, v) => (typeof v === 'bigint' ? Number(v) : v)).slice(0, 400) : undefined,
    error: first?.error?.slice(0, 300),
  };
}
