'use client';

import { useState } from 'react';
import { LENGTHS, type InterviewDifficulty, type Length } from '@/lib/interview';

const DIFFS: InterviewDifficulty[] = ['easy', 'medium', 'hard', 'mixed'];

/** The model can only propose. Nothing starts, and no timer runs, until the learner presses Start. */
export default function InterviewConfirm({ length: l0, difficulty: d0, note, onStart, disabled }: {
  length: Length; difficulty: InterviewDifficulty; note?: string; onStart: (l: Length, d: InterviewDifficulty) => void; disabled?: boolean;
}) {
  const [length, setLength] = useState(l0);
  const [difficulty, setDifficulty] = useState(d0);
  return (
    <div className="fade-in mx-auto flex max-w-md flex-col gap-4">
      <h2 className="text-lg font-semibold">Mock interview</h2>
      {note && <p className="text-sm text-text2">{note}</p>}
      <fieldset><legend className="mb-1 text-sm text-text2">Length</legend>
        <div className="flex flex-wrap gap-2">{(Object.keys(LENGTHS) as Length[]).map((k) => <button key={k} className={`chip ${k === length ? 'border-accent bg-accent-soft' : ''}`} aria-pressed={k === length} onClick={() => setLength(k)}>{LENGTHS[k].label} · {LENGTHS[k].questions} questions</button>)}</div></fieldset>
      <fieldset><legend className="mb-1 text-sm text-text2">Difficulty</legend>
        <div className="flex flex-wrap gap-2">{DIFFS.map((d) => <button key={d} className={`chip ${d === difficulty ? 'border-accent bg-accent-soft' : ''}`} aria-pressed={d === difficulty} onClick={() => setDifficulty(d)}>{d}</button>)}</div></fieldset>
      <p className="text-xs text-text2">The timer starts when you press Start. No hints or solutions during the interview.</p>
      <button className="btn btn-primary self-start" disabled={disabled} onClick={() => onStart(length, difficulty)}>Start {LENGTHS[length].minutes}-minute interview</button>
    </div>
  );
}
