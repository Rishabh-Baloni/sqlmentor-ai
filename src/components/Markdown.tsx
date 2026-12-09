'use client';

import { Check, Copy } from 'lucide-react';
import { Fragment, useState } from 'react';
import { highlightSql, parseBlocks, parseInline } from '@/lib/markdown';

const TOK: Record<string, string> = { kw: 'font-medium text-accent', str: 'text-good', num: 'text-bad', com: 'italic text-text2', txt: '' };

function Inline({ text }: { text: string }) {
  return <>{parseInline(text).map((p, i) => {
    if (p.t === 'code') return <code key={i} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">{p.s}</code>;
    if (p.t === 'b') return <strong key={i} className="font-semibold"><Inline text={p.s} /></strong>;
    if (p.t === 'i') return <em key={i}><Inline text={p.s} /></em>;
    return <Fragment key={i}>{p.s}</Fragment>;
  })}</>;
}

function CodeBlock({ lang, code, open }: { lang: string; code: string; open: boolean }) {
  const [copied, setCopied] = useState(false);
  const sql = lang === '' || lang === 'sql' || lang === 'sqlite';
  const copy = async () => { try { await navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* clipboard blocked */ } };
  return (
    <div className="group relative my-1 overflow-hidden rounded-lg border border-line bg-muted">
      <pre className="overflow-x-auto p-3 pr-16 font-mono text-[13px] leading-relaxed"><code>
        {sql ? highlightSql(code).map((t, i) => <span key={i} className={TOK[t.k]}>{t.s}</span>) : code}
        {open && <span className="animate-pulse text-text2">▍</span>}
      </code></pre>
      {!open && <button className="absolute right-1.5 top-1.5 inline-flex items-center gap-1 rounded-md border border-line bg-surface px-1.5 py-0.5 text-xs text-text2 hover:text-text" onClick={copy} aria-label="Copy code">
        {copied ? <Check size={12} /> : <Copy size={12} />}{copied ? 'Copied' : 'Copy'}
      </button>}
    </div>
  );
}

/** Renders companion Markdown as React nodes only (never HTML), so model output cannot inject markup or script. */
export default function Markdown({ text, maxCodeLines }: { text: string; maxCodeLines?: number }) {
  return (
    <div className="space-y-3 break-words leading-[1.65] [&>*:first-child]:mt-0 [&>*:last-child]:mb-0">
      {parseBlocks(text).map((b, i) => {
        switch (b.t) {
          case 'code':
            // Guard: while the learner is still working on an answer, a long SQL block would give the solution away.
            if (maxCodeLines !== undefined && b.code.split('\n').length > maxCodeLines) return <p key={i} className="rounded-lg border border-dashed border-line px-3 py-2 text-xs text-text2">A longer code example was left out so you can try it yourself. Use “Show solution” if you want the full answer.</p>;
            return <CodeBlock key={i} lang={b.lang} code={b.code} open={b.open} />;
          case 'h': return <h4 key={i} className="pt-1 font-display text-base font-semibold leading-snug"><Inline text={b.text} /></h4>;
          case 'ul': return <ul key={i} className="list-disc space-y-1.5 pl-5 marker:text-text2">{b.items.map((x, j) => <li key={j}><Inline text={x} /></li>)}</ul>;
          case 'ol': return <ol key={i} className="list-decimal space-y-1.5 pl-5 marker:text-text2">{b.items.map((x, j) => <li key={j}><Inline text={x} /></li>)}</ol>;
          case 'quote': return <blockquote key={i} className="border-l-2 border-accent pl-3 text-text2"><Inline text={b.text} /></blockquote>;
          case 'table': return (
            <div key={i} className="overflow-x-auto rounded-lg border border-line">
              <table className="w-full border-collapse text-left text-[13px]">
                <thead className="bg-muted"><tr>{b.head.map((c, j) => <th key={j} className="px-2.5 py-1.5 font-medium"><Inline text={c} /></th>)}</tr></thead>
                <tbody>{b.rows.map((r, j) => <tr key={j} className="border-t border-line">{r.map((c, k) => <td key={k} className="px-2.5 py-1.5 font-mono"><Inline text={c} /></td>)}</tr>)}</tbody>
              </table>
            </div>
          );
          default: return <p key={i}><Inline text={b.text} /></p>;
        }
      })}
    </div>
  );
}
