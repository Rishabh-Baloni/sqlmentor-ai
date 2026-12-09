'use client';

import { Play, Send, Square } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useMemo, useRef, useState } from 'react';
import { setupSql } from '@/content/setupSql';
import type { Exercise } from '@/content/types';
import type { ExecutionClient } from '@/engine/client';
import type { Cell, ExecOutcome } from '@/engine/types';
import { describeMismatch } from '@/grading/feedback';
import { evaluate, type EvaluationReport } from '@/grading/evaluate';
import ResultsTable from './ResultsTable';

const SqlEditor = dynamic(() => import('./SqlEditor'), { ssr: false, loading: () => <div className="min-h-48 border-y border-line" /> });

/** Authored numbers that are whole become INTEGER cells (shown as 1, not 1.0). */
const toCells = (rows: (number | string | null)[][]): Cell[][] => rows.map((r) => r.map((c) => (typeof c === 'number' && Number.isInteger(c) ? BigInt(c) : c)));

export interface Submission { report: EvaluationReport; sql: string }

const VERDICT_LABEL: Record<string, string> = {
  accepted: 'Correct', wrong_answer: 'Not yet', syntax_error: 'Syntax error', execution_error: 'Query error',
  time_limit: 'Too slow', result_limit: 'Result too large', cancelled: 'Cancelled', internal_error: 'Checker problem',
};

export default function Workbench({
  exercise, client, engineReady, mode, onSubmit, onRunError, submitLabel = 'Submit', disabled = false,
}: {
  exercise: Exercise;
  client: ExecutionClient;
  engineReady: boolean;
  /** interview: no expected output or checker detail is shown, only that an answer was recorded. */
  mode: 'practice' | 'interview';
  onSubmit: (s: Submission) => void;
  onRunError?: (message: string, sql: string) => void;
  submitLabel?: string;
  disabled?: boolean;
}) {
  const [sql, setSql] = useState('');
  const [busy, setBusy] = useState<null | 'run' | 'submit'>(null);
  const [out, setOut] = useState<ExecOutcome | null>(null);
  const [last, setLast] = useState<Submission | null>(null);
  // Phones: put the editor within reach first; the sample data is one tap away.
  const [schemaOpen, setSchemaOpen] = useState(() => typeof window === 'undefined' || window.innerWidth >= 640);
  const sample = exercise.datasets[0];
  const sampleSetup = useMemo(() => setupSql(exercise.tables, sample.data), [exercise, sample]);
  const schema = useMemo(() => Object.fromEntries(exercise.tables.map((t) => [t.name, t.columns.map((c) => c.name)])), [exercise]);
  const runId = useRef(0);

  const run = async () => {
    if (!sql.trim() || busy || !engineReady) return;
    const id = ++runId.current;
    setBusy('run'); setLast(null);
    const r = await client.execute({ sql, setupSql: sampleSetup, mode: 'readonly', sessionKey: null });
    if (id !== runId.current) return;
    setOut(r); setBusy(null);
    if (mode === 'practice' && r.status === 'error' && r.kind !== 'cancelled') onRunError?.(r.message, sql);
  };

  const submit = async () => {
    if (!sql.trim() || busy || !engineReady) return;
    setBusy('submit'); setOut(null);
    const report = await evaluate(exercise, sql, client.execute);
    const s = { report, sql };
    setLast(s); setBusy(null);
    onSubmit(s);
  };

  const firstFail = last?.report.datasets.find((d) => d.verdict !== 'accepted');
  const sampleFail = last?.report.datasets[0]?.verdict === 'wrong_answer' ? last.report.datasets[0] : undefined;

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div>
        <button className="mb-1 text-xs text-text2 underline-offset-2 hover:underline" onClick={() => setSchemaOpen((o) => !o)}>{schemaOpen ? 'Hide' : 'Show'} schema and sample data</button>
        {schemaOpen && (
          <div className="grid gap-3 sm:grid-cols-2">
            {exercise.tables.map((t) => (
              <div key={t.name} className="min-w-0">
                <div className="mb-1 font-mono text-xs text-text2">{t.name}({t.columns.map((c) => c.name).join(', ')})</div>
                <ResultsTable label={`${t.name} sample data`} columns={t.columns.map((c) => c.name)} rows={toCells(sample.data[t.name] ?? [])} />
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="overflow-hidden rounded-xl border border-line bg-surface shadow-sm focus-within:border-accent">
        <SqlEditor value={sql} onChange={setSql} onRun={run} onSubmit={submit} schema={schema} />
        <div className="flex flex-wrap items-center gap-2 border-t border-line p-2">
          <button className="btn" onClick={run} disabled={!!busy || !engineReady || disabled || !sql.trim()}><Play size={14} />Run</button>
          <button className="btn btn-primary" onClick={submit} disabled={!!busy || !engineReady || disabled || !sql.trim()}><Send size={14} />{submitLabel}</button>
          {busy && <button className="btn" onClick={() => client.cancel()}><Square size={14} />Cancel</button>}
          <span className="ml-auto text-xs text-text2">{!engineReady ? 'Getting ready…' : busy ? 'Running…' : 'Ctrl/⌘+Enter runs'}</span>
        </div>
      </div>

      {out?.status === 'ok' && (
        <div className="fade-in">
          <div className="mb-1 text-xs text-text2">Your output on the sample data · {out.rows.length} row{out.rows.length === 1 ? '' : 's'}{out.truncated ? ' (truncated)' : ''}</div>
          <ResultsTable label="Query output" columns={out.columns} rows={out.rows} />
        </div>
      )}
      {out?.status === 'error' && out.kind !== 'cancelled' && (
        <div className="fade-in rounded-lg bg-bad-soft p-3 text-sm text-bad" role="alert"><b>{out.kind === 'syntax' ? 'Syntax error' : out.kind === 'timeout' ? 'Timed out' : 'Error'}:</b> {out.message}</div>
      )}
      {out?.status === 'error' && out.kind === 'cancelled' && <div className="text-sm text-text2">Cancelled.</div>}

      {last && mode === 'interview' && <div className="fade-in rounded-lg bg-muted p-3 text-sm">Answer recorded. Results are shown after the interview.</div>}

      {last && mode === 'practice' && (
        <div className={`fade-in rounded-xl border p-4 text-sm leading-[22px] ${last.report.verdict === 'accepted' ? 'border-good/40 bg-good-soft' : 'border-bad/30 bg-bad-soft/60'}`} role="status">
          <div className="mb-1 flex flex-wrap items-center gap-2">
            <span className={`font-display text-base font-semibold ${last.report.verdict === 'accepted' ? 'text-good' : 'text-bad'}`}>{VERDICT_LABEL[last.report.verdict] ?? last.report.verdict}</span>
            <span className="text-xs text-text2">Checker · {last.report.passed} of {last.report.total} passed</span>
          </div>
          <ul className="list-disc space-y-0.5 pl-5">{last.report.feedback.filter((f) => f && !/^Passed \d+ of \d+ datasets?\.?$/i.test(f)).map((f, i) => <li key={i}>{f}</li>)}</ul>
          {firstFail && !sampleFail && firstFail.mismatch && <p className="mt-1 text-xs text-text2">The failing data is hidden grading data (“{firstFail.label}”), so its rows are not shown.</p>}
          {sampleFail?.mismatch && sampleFail.mismatch.type === 'rows' && (
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div><div className="mb-1 text-xs text-text2">Expected on sample</div><ResultsTable label="Expected" columns={exercise.columns} rows={toCells(sample.expected)} /></div>
              <div>
                <div className="mb-1 text-xs text-text2">Missing ({sampleFail.mismatch.missing.length}) · unexpected ({sampleFail.mismatch.extra.length})</div>
                <ResultsTable label="Missing and unexpected rows" columns={exercise.columns} rows={[...sampleFail.mismatch.missing, ...sampleFail.mismatch.extra]} highlight={sampleFail.mismatch.extra.map((_, i) => sampleFail.mismatch && sampleFail.mismatch.type === 'rows' ? sampleFail.mismatch.missing.length + i : 0)} />
              </div>
            </div>
          )}
          {sampleFail?.mismatch && sampleFail.mismatch.type !== 'rows' && !last.report.feedback.includes(describeMismatch(sampleFail.mismatch)) && <p className="mt-1 text-xs text-text2">{describeMismatch(sampleFail.mismatch)}</p>}
        </div>
      )}
    </div>
  );
}
