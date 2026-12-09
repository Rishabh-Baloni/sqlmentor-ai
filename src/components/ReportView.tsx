'use client';

import { useState } from 'react';
import { conceptName } from '@/content/bank';
import { layoutSql } from '@/lib/sqlFormat';
import CopyButton from './CopyButton';
import type { FollowUpResult } from '@/content/followups';
import { clock, type Report } from '@/lib/interview';

export default function ReportView({ report, followups = [], notes = [], onPractice }: { report: Report; followups?: FollowUpResult[]; notes?: { title: string; notes: string }[]; onPractice: (prompt: string) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="fade-in flex flex-col gap-4">
      <header>
        <h2 className="text-lg font-semibold">Interview report</h2>
        <p className="text-sm text-text2">{report.score} of {report.total} correct · {clock(report.usedMs)} used{report.timedOut ? ' · time ran out' : ''} · graded by running your queries, not by AI</p>
      </header>
      <ul className="flex flex-col gap-2">
        {report.items.map((it, i) => (
          <li key={it.exercise.id} className="card p-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">Q{i + 1}. {it.exercise.title}</span>
              <span className={`rounded-full px-2 py-0.5 text-xs ${it.correct ? 'bg-good-soft text-good' : 'bg-bad-soft text-bad'}`}>{it.correct ? 'correct' : it.answer ? (it.answer.skipped ? 'skipped' : 'not correct') : 'not reached'}</span>
              <span className="text-xs text-text2">{it.exercise.concepts.map(conceptName).join(', ')}</span>
              <button className="btn btn-ghost ml-auto" onClick={() => setOpen(open === it.exercise.id ? null : it.exercise.id)}>{open === it.exercise.id ? 'Hide' : 'Review'}</button>
            </div>
            {open === it.exercise.id && (
              <div className="fade-in mt-2 flex flex-col gap-2">
                <p className="text-text2">{it.exercise.prompt}</p>
                {it.answer?.sql && <div><div className="text-xs text-text2">Your query</div><pre className="overflow-auto rounded-md bg-muted p-2 font-mono text-[13px]">{it.answer.sql}</pre></div>}
                <div><div className="flex items-center justify-between text-xs text-text2"><span>Reference solution</span><CopyButton text={layoutSql(it.exercise.reference)} /></div><pre className="overflow-auto rounded-md bg-muted p-2 font-mono text-[13px]">{layoutSql(it.exercise.reference)}</pre></div>
                <p className="text-text2">{it.exercise.explanation}</p>
              </div>
            )}
          </li>
        ))}
      </ul>
      {followups.length > 0 && (
        <section className="card p-3 text-sm" aria-label="Follow-up results">
          <div className="mb-1 flex items-center gap-2"><b>Follow-up questions</b><span className="text-xs text-text2">{followups.filter((f) => f.right).length} of {followups.length} right · multiple choice, scored by the app, separate from the SQL score</span></div>
          <ul className="flex flex-col gap-2">
            {followups.map((f) => (
              <li key={f.id}><span className={f.right ? 'text-good' : 'text-bad'}>{f.right ? '✓' : '✗'}</span> {f.question}
                <div className="text-text2">You: {f.picked}{f.right ? '' : ` · Correct: ${f.correct}`}. {f.explanation}</div></li>
            ))}
          </ul>
        </section>
      )}
      {notes.some((n) => n.notes.trim()) && (
        <section className="card p-3 text-sm" aria-label="Your explanations">
          <div className="mb-1"><b>Your explanations</b> <span className="text-xs text-text2">qualitative, never scored. Ask the companion for feedback on them.</span></div>
          <ul className="flex flex-col gap-1">{notes.filter((n) => n.notes.trim()).map((n, i) => <li key={i}><span className="text-text2">{n.title}:</span> {n.notes}</li>)}</ul>
        </section>
      )}
      <div className="grid gap-3 text-sm sm:grid-cols-2">
        <div className="card p-3"><div className="mb-1 text-xs text-text2">Strong</div>{report.strong.length ? report.strong.map(conceptName).join(', ') : 'Nothing clearly shown yet.'}</div>
        <div className="card p-3"><div className="mb-1 text-xs text-text2">To work on</div>{report.weak.length ? report.weak.map(conceptName).join(', ') : 'Nothing missed.'}</div>
      </div>
      {report.weak.length > 0 && <button className="btn btn-primary self-start" onClick={() => onPractice(`Give me practice on: ${report.weak.slice(0, 3).map(conceptName).join(', ')}`)}>Practise the weak spots</button>}
      <p className="text-xs text-text2">This is practice feedback on generic questions. It does not predict the outcome of any real interview.</p>
    </div>
  );
}
