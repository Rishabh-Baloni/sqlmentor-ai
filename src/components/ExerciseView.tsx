'use client';

import { Check, ChevronDown, Copy, Eye, Lightbulb, MessageCircleQuestion, Route } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { highlightSql } from '@/lib/markdown';
import { layoutSql } from '@/lib/sqlFormat';
import { conceptName } from '@/content/bank';
import type { Exercise } from '@/content/types';
import type { ExecutionClient } from '@/engine/client';
import type { Assist } from '@/lib/events';
import Workbench, { type Submission } from './Workbench';

const TOK: Record<string, string> = { kw: 'font-medium text-accent', str: 'text-good', num: 'text-warm', com: 'italic text-text2', txt: '' };
function SolutionPanel({ sql, explanation }: { sql: string; explanation?: string }) {
  const [open, setOpen] = useState(true);
  const [copied, setCopied] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const code = layoutSql(sql);
  useEffect(() => { ref.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, []);
  const copy = async () => { try { await navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* clipboard blocked */ } };
  return (
    <section ref={ref} className="fade-in overflow-hidden rounded-xl border border-line bg-surface" aria-label="Reference solution">
      <div className="flex items-center justify-between px-4 py-2.5">
        <span className="font-display text-sm font-semibold">Reference solution</span>
        <button className="inline-flex items-center gap-1 text-xs text-text2 hover:text-text" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {open ? 'Hide solution' : 'Show solution'}<ChevronDown size={14} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      </div>
      {open && (
        <div className="space-y-3 border-t border-line p-4">
          <div className="relative rounded-lg bg-muted">
            <pre className="overflow-x-auto p-3.5 pr-20 font-mono text-[13px] leading-6"><code>{highlightSql(code).map((t, i) => <span key={i} className={TOK[t.k]}>{t.s}</span>)}</code></pre>
            <button className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-1 text-xs text-text2 hover:text-text" onClick={copy} aria-label="Copy SQL">
              {copied ? <Check size={12} /> : <Copy size={12} />}{copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          {explanation && <p className="text-sm leading-6 text-text2">{explanation}</p>}
          <p className="text-xs text-text2">Other correct queries also pass; the checker compares results, not text.</p>
        </div>
      )}
    </section>
  );
}

export default function ExerciseView({
  exercise, reason, client, engineReady, onSubmit, onAssist, onRunError, onReveal, run,
}: {
  exercise: Exercise; reason?: string; client: ExecutionClient; engineReady: boolean;
  onSubmit: (s: Submission) => void;
  onAssist: (level: Assist) => void;
  onRunError: (message: string, sql: string) => void;
  onReveal: () => void;
  run?: { index: number; total: number; label: string; onSkip: () => void; onEnd: () => void };
}) {
  const [confirm, setConfirm] = useState(false);
  const [shown, setShown] = useState(false);

  return (
    <div className="fade-in flex flex-col gap-4">
      {run && (
        <div className="flex items-center gap-2 text-xs text-text2">
          <span>Practice · {run.label} · {run.index + 1} of {run.total}</span>
          <button className="btn btn-ghost ml-auto !px-2 !py-0.5 text-xs" onClick={run.onSkip}>Skip</button>
          <button className="btn btn-ghost !px-2 !py-0.5 text-xs" onClick={run.onEnd}>End practice</button>
        </div>
      )}
      <header>
        <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-text2">
          <span className="rounded-md bg-accent-soft px-2 py-0.5 font-medium text-accent">{exercise.difficulty}</span>
          {exercise.concepts.slice(0, 3).map((c) => <span key={c} className="rounded-full bg-muted px-2 py-0.5">{conceptName(c)}</span>)}
          {!exercise.verified && (
            <span className="rounded-full bg-warn-soft px-2 py-0.5" title="AI-generated. It runs, but nobody has proven the reference answers the question. It does not count toward mastery or interviews.">Experimental · AI-generated</span>
          )}
        </div>
        <h2 className="text-2xl font-semibold leading-8">{exercise.title}</h2>
        {reason && <p className="mt-0.5 text-sm text-text2">{reason}</p>}
        <p className="mt-2 text-base leading-relaxed">{exercise.prompt}</p>
        {exercise.rules.length > 0 && <ul className="mt-2 list-disc pl-5 text-sm text-text2">{exercise.rules.map((r, i) => <li key={i}>{r}</li>)}</ul>}
      </header>

      <Workbench key={exercise.id} exercise={exercise} client={client} engineReady={engineReady} mode="practice" onSubmit={onSubmit} onRunError={onRunError} />

      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
        <span className="mr-1 text-xs uppercase tracking-wide text-text2">Need help?</span>
        <button className="btn" onClick={() => onAssist('hint')}><Lightbulb size={14} />Small hint</button>
        <button className="btn" onClick={() => onAssist('concept')}><MessageCircleQuestion size={14} />Explain the concept</button>
        <button className="btn" onClick={() => onAssist('walkthrough')}><Route size={14} />Walk me through my mistake</button>
        {!shown && !confirm && <button className="btn" onClick={() => setConfirm(true)}><Eye size={14} />Show solution</button>}
        {confirm && !shown && (
          <span className="flex items-center gap-2 text-sm">
            Reveal the solution? It will count as assisted.
            <button className="btn btn-primary" onClick={() => { setShown(true); setConfirm(false); onReveal(); }}>Reveal</button>
            <button className="btn btn-ghost" onClick={() => setConfirm(false)}>Not yet</button>
          </span>
        )}
      </div>

      {shown && <SolutionPanel sql={exercise.reference} explanation={exercise.explanation} />}
    </div>
  );
}
