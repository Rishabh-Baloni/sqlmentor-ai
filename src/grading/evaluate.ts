import { setupSql } from '../content/setupSql';
import type { Dataset, Exercise } from '../content/types';
import type { Cell, ExecOutcome, Executor } from '../engine/types';
import { compareResults, type Mismatch } from './compare';
import { describeFailure } from './feedback';

export type Verdict =
  | 'accepted'
  | 'wrong_answer'
  | 'syntax_error'
  | 'execution_error'
  | 'time_limit'
  | 'result_limit'
  | 'cancelled'
  | 'internal_error';

export interface DatasetReport {
  datasetId: string;
  label: string;
  tags: string[];
  verdict: Verdict;
  mismatch?: Mismatch;
  error?: string;
  expectedRowCount: number;
  actualRowCount?: number;
  elapsedMs: number;
}

/** Plain data: later phases can store it as learning evidence without any UI types. */
export interface EvaluationReport {
  exerciseId: string;
  concepts: string[];
  sql: string;
  verdict: Verdict;
  passed: number;
  total: number;
  /** Datasets that were actually run; evaluation stops early when running more cannot help. */
  datasets: DatasetReport[];
  feedback: string[];
}

function errorVerdict(outcome: Extract<ExecOutcome, { status: 'error' }>): Verdict {
  switch (outcome.kind) {
    case 'syntax':
      return 'syntax_error';
    case 'runtime':
    case 'forbidden':
      return 'execution_error';
    case 'timeout':
      return 'time_limit';
    case 'limit':
      return 'result_limit';
    case 'cancelled':
      return 'cancelled';
    default:
      return 'internal_error';
  }
}

export function judge(exercise: Exercise, dataset: Dataset, outcome: ExecOutcome): DatasetReport {
  const base = {
    datasetId: dataset.id,
    label: dataset.label,
    tags: dataset.tags,
    expectedRowCount: dataset.expected.length,
    elapsedMs: outcome.elapsedMs,
  };
  if (outcome.status === 'error') return { ...base, verdict: errorVerdict(outcome), error: outcome.message };
  // A cut-off result can look right by accident, so it is never compared.
  if (outcome.truncated) {
    return { ...base, verdict: 'result_limit', error: `The result exceeded the ${outcome.truncated} limit.` };
  }
  const mismatch = compareResults(
    { columns: exercise.columns, rows: dataset.expected as Cell[][] },
    outcome,
    exercise.compare,
  );
  return {
    ...base,
    verdict: mismatch ? 'wrong_answer' : 'accepted',
    mismatch: mismatch ?? undefined,
    actualRowCount: outcome.rows.length,
  };
}

/**
 * Grades `sql` against authored expected results. The only inputs are the
 * trusted exercise and the student's text: nothing the student sends can
 * change what counts as correct.
 */
export async function evaluate(
  exercise: Exercise,
  sql: string,
  execute: Executor,
  signal?: AbortSignal,
): Promise<EvaluationReport> {
  const datasets: DatasetReport[] = [];
  let stopped: Verdict | null = null;

  for (const dataset of exercise.datasets) {
    if (signal?.aborted) {
      stopped = 'cancelled';
      break;
    }
    let report: DatasetReport;
    try {
      const outcome = await execute({
        sql,
        setupSql: setupSql(exercise.tables, dataset.data),
        mode: 'readonly',
        sessionKey: null,
      });
      report = judge(exercise, dataset, outcome);
    } catch (error) {
      report = judge(exercise, dataset, { status: 'error', kind: 'internal', message: String(error), elapsedMs: 0 });
    }
    datasets.push(report);
    // Wrong rows are worth checking on other data; every other failure would just repeat.
    if (report.verdict !== 'accepted' && report.verdict !== 'wrong_answer') {
      stopped = report.verdict;
      break;
    }
  }

  const passed = datasets.filter((d) => d.verdict === 'accepted').length;
  const total = exercise.datasets.length;
  const verdict: Verdict = stopped ?? (passed === total ? 'accepted' : 'wrong_answer');

  return {
    exerciseId: exercise.id,
    concepts: exercise.concepts,
    sql,
    verdict,
    passed,
    total,
    datasets,
    feedback: describeFailure(exercise, verdict, datasets, passed),
  };
}
