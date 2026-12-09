'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { demoById } from '@/content/demos';
import { setupSql } from '@/content/setupSql';
import type { AuthoredCell, TableData } from '@/content/types';
import type { ExecutionClient } from '@/engine/client';
import type { ExecOutcome } from '@/engine/types';
import DataTable from './DataTable';
import ResultsTable from './ResultsTable';

export default function DemoView({
  demoId, variantId, client, engineReady, onVariant, onPredicted,
}: {
  demoId: string; variantId?: string; client: ExecutionClient; engineReady: boolean;
  onVariant: (variantId: string) => void;
  onPredicted: (correct: boolean) => void;
}) {
  const demo = demoById(demoId)!;
  const [vid, setVid] = useState(variantId ?? demo.variants[0].id);
  const variant = demo.variants.find((v) => v.id === vid) ?? demo.variants[0];
  const [off, setOff] = useState<Set<string>>(new Set()); // `${table}:${id}` rows switched off
  const [result, setResult] = useState<ExecOutcome | null>(null);
  const [used, setUsed] = useState<Record<string, Set<string>>>({});
  const [picked, setPicked] = useState<number | null>(null);

  const data: TableData = useMemo(() => Object.fromEntries(
    Object.entries(demo.data).map(([t, rows]) => [t, rows.filter((r) => !off.has(`${t}:${r[0]}`))]),
  ), [demo, off]);
  const setup = useMemo(() => setupSql(demo.tables, data), [demo, data]);

  // The engine runs one query at a time; queue demo runs so a re-render never hits "busy".
  const chain = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    if (!engineReady) return;
    let live = true;
    chain.current = chain.current.then(async () => {
      if (!live) return;
      const r = await client.execute({ sql: variant.sql, setupSql: setup, mode: 'readonly', sessionKey: null });
      if (!live) return;
      const next: Record<string, Set<string>> = {};
      for (const [t, q] of Object.entries(variant.used ?? {})) {
        if (!live) return;
        const u = await client.execute({ sql: q, setupSql: setup, mode: 'readonly', sessionKey: null });
        if (u.status === 'ok') next[t] = new Set(u.rows.map((row) => String(row[0])));
      }
      if (live) { setResult(r); setUsed(next); }
    }).catch(() => undefined);
    return () => { live = false; };
  }, [client, engineReady, variant, setup]);

  const toggle = (table: string, id: string) => setOff((s) => { const n = new Set(s); const k = `${table}:${id}`; if (n.has(k)) n.delete(k); else n.add(k); return n; });

  return (
    <div className="fade-in flex flex-col gap-4">
      <header>
        <h2 className="text-lg font-semibold">{demo.title}</h2>
        <p className="mt-1 text-sm text-text2">{demo.blurb}</p>
      </header>

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Variants">
        {demo.variants.map((v) => (
          <button key={v.id} role="tab" aria-selected={v.id === vid} onClick={() => { setVid(v.id); onVariant(v.id); }}
            className={`chip ${v.id === vid ? 'border-accent bg-accent-soft' : ''}`}>{v.label}</button>
        ))}
      </div>

      <div className={`grid gap-3 ${demo.tables.length > 1 ? 'sm:grid-cols-2' : ''}`}>
        {demo.tables.map((t) => {
          const all = demo.data[t.name] as AuthoredCell[][];
          const enabled = new Set(all.filter((r) => !off.has(`${t.name}:${r[0]}`)).map((r) => String(r[0])));
          return <DataTable key={t.name} name={t.name} columns={t.columns.map((c) => c.name)} rows={all} used={used[t.name]} enabled={enabled} onToggle={(id) => toggle(t.name, id)} />;
        })}
      </div>
      <p className="-mt-2 text-xs text-text2">Untick a row to remove it from the data and watch the result change.</p>

      <pre className="overflow-auto rounded-lg border border-line bg-muted p-3 font-mono text-[13px] leading-relaxed">{variant.sql}</pre>

      {!engineReady && <p className="text-sm text-text2">Getting ready…</p>}
      {result?.status === 'ok' && (
        <div>
          <div className="mb-1 text-xs text-text2">Result · {result.rows.length} row{result.rows.length === 1 ? '' : 's'} (computed by SQLite in your browser)</div>
          <ResultsTable label="Demo result" columns={result.columns} rows={result.rows} />
        </div>
      )}
      {result?.status === 'error' && <div className="rounded-lg bg-bad-soft p-3 text-sm text-bad">{result.message}</div>}
      <p className="rounded-lg bg-accent-soft p-3 text-sm"><b>Why: </b>{variant.note}</p>

      <section className="card p-4">
        <h3 className="mb-2 text-sm font-semibold">Predict</h3>
        <p className="mb-2 text-sm">{demo.predict.question}</p>
        <div className="flex flex-col gap-2">
          {demo.predict.options.map((o, i) => {
            const state = picked === null ? '' : i === demo.predict.answer ? 'border-good bg-good-soft' : i === picked ? 'border-bad bg-bad-soft' : 'opacity-60';
            return <button key={i} disabled={picked !== null} className={`card px-3 py-2 text-left text-sm hover:border-accent ${state}`} onClick={() => { setPicked(i); onPredicted(i === demo.predict.answer); }}>{o}</button>;
          })}
        </div>
        {picked !== null && <p className="fade-in mt-2 text-sm text-text2" role="status">{picked === demo.predict.answer ? 'Right. ' : 'Not quite. '}{demo.predict.why}</p>}
      </section>
    </div>
  );
}
