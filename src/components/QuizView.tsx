'use client';

import { useState } from 'react';
import type { Quiz } from '@/lib/workspace';

export default function QuizView({ quiz, onAnswered }: { quiz: Quiz; onAnswered: (correct: boolean, picked: string) => void }) {
  const [picked, setPicked] = useState<number | null>(null);
  const done = picked !== null;
  return (
    <div className="fade-in mx-auto flex max-w-xl flex-col gap-3">
      <h2 className="text-lg font-semibold">{quiz.question}</h2>
      <div className="flex flex-col gap-2" role="radiogroup" aria-label="Answers">
        {quiz.options.map((o, i) => {
          const state = !done ? '' : i === quiz.correctIndex ? 'border-good bg-good-soft' : i === picked ? 'border-bad bg-bad-soft' : 'opacity-60';
          return (
            <button key={i} role="radio" aria-checked={picked === i} disabled={done} className={`card px-4 py-3 text-left text-sm hover:border-accent ${state}`}
              onClick={() => { setPicked(i); onAnswered(i === quiz.correctIndex, o); }}>{o}</button>
          );
        })}
      </div>
      {done && <p className="fade-in rounded-lg bg-muted p-3 text-sm" role="status"><b>{picked === quiz.correctIndex ? 'Right. ' : 'Not quite. '}</b>{quiz.explanation}</p>}
    </div>
  );
}
