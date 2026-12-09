'use client';

import { useState } from 'react';

export default function StepsView({ title, steps }: { title: string; steps: { text: string; sql?: string }[] }) {
  const [n, setN] = useState(1);
  return (
    <div className="fade-in mx-auto flex max-w-xl flex-col gap-3">
      <h2 className="text-lg font-semibold">{title}</h2>
      <ol className="flex flex-col gap-2">
        {steps.slice(0, n).map((s, i) => (
          <li key={i} className="fade-in card p-3 text-sm">
            <div className="mb-1 text-xs text-text2">Step {i + 1}</div>
            <p>{s.text}</p>
            {s.sql && <pre className="mt-2 overflow-auto rounded-md bg-muted p-2 font-mono text-[13px]">{s.sql}</pre>}
          </li>
        ))}
      </ol>
      {n < steps.length ? <button className="btn self-start" onClick={() => setN(n + 1)}>Next step</button> : <p className="text-sm text-text2">That is the whole path.</p>}
    </div>
  );
}
