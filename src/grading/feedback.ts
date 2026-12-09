import type { Exercise } from '../content/types';
import type { DatasetReport, Verdict } from './evaluate';
import type { Mismatch } from './compare';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function describeMismatch(mismatch: Mismatch): string {
  switch (mismatch.type) {
    case 'column_count':
      return `Expected ${plural(mismatch.expected, 'column')}, but your query returned ${mismatch.actual}.`;
    case 'column_names':
      return `Column names must be ${mismatch.expected.join(', ')}; yours are ${mismatch.actual.join(', ')}.`;
    case 'rows':
      return (
        `Expected ${plural(mismatch.expectedCount, 'row')} and got ${mismatch.actualCount}: ` +
        `${mismatch.missing.length} missing, ${mismatch.extra.length} unexpected.`
      );
    case 'order':
      return `The right rows were returned in the wrong order (first difference near row ${mismatch.firstWrongRow}).`;
  }
}

/** Every sentence comes from observed results; causes are worded as possibilities. */
export function describeFailure(
  exercise: Exercise,
  verdict: Verdict,
  reports: DatasetReport[],
  passed: number,
): string[] {
  const total = exercise.datasets.length;
  if (verdict === 'accepted') return [`All ${total} datasets passed.`];
  if (verdict === 'cancelled') return ['Evaluation was cancelled. Nothing was graded.'];
  if (verdict === 'internal_error') {
    return ['The grader itself failed, so this is not counted as your mistake.', reports.at(-1)?.error ?? ''];
  }
  const failed = reports.find((r) => r.verdict !== 'accepted');
  if (!failed) return [];
  if (verdict === 'syntax_error') return [`SQLite could not parse the query: ${failed.error}`];
  if (verdict === 'execution_error') return [`The query could not run: ${failed.error}`];
  if (verdict === 'time_limit') return ['The query did not finish in time. Check for a missing join condition or an endless recursion.'];
  if (verdict === 'result_limit') return [`${failed.error} A partial result is never accepted.`];

  const lines = [`Passed ${passed} of ${total} datasets.`];
  lines.push(`First failure: ${failed.label}.`);
  if (failed.mismatch) lines.push(describeMismatch(failed.mismatch));
  // A data-specific hint only makes sense when the query handles some data correctly.
  const wrongShape = failed.mismatch?.type === 'column_count' || failed.mismatch?.type === 'column_names';
  const hint = exercise.datasets.find((d) => d.id === failed.datasetId)?.hint;
  if (hint && !wrongShape && passed > 0) lines.push(`Possible cause: ${hint}`);
  return lines;
}

/**
 * Lesson mistakes worth pointing to. When even the sample fails, the other data
 * cannot tell causes apart, so only the sample's own mapping is used.
 */
export function relatedMistakes(
  datasets: { id: string; review?: string }[],
  results: { datasetId: string; verdict: string }[],
): string[] {
  const failed = new Set(results.filter((r) => r.verdict === 'wrong_answer').map((r) => r.datasetId));
  if (!results.some((r) => r.verdict === 'accepted')) return [];
  const sample = datasets[0];
  const relevant = failed.has(sample.id) ? [sample] : datasets.filter((d) => failed.has(d.id));
  return [...new Set(relevant.flatMap((d) => (d.review ? [d.review] : [])))];
}
