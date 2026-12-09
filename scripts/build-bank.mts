/**
 * Builds src/content/bank-extra.json from scripts/author/sets/*.mts.
 * Every reference runs on the real engine against every dataset; alternatives must be accepted and wrong
 * queries must be rejected by the same deterministic evaluator the app uses. Fails loudly on any problem.
 * Run: npx tsx scripts/build-bank.mts
 */
import { readdirSync, readFileSync, writeFileSync } from 'fs';
import { directExecutor } from '../tests/helpers';
import { setupSql } from '../src/content/setupSql';
import { evaluate } from '../src/grading/evaluate';
import type { Exercise } from '../src/content/types';
import type { Authored } from './author/kit.mts';

const run = await directExecutor();
const base = JSON.parse(readFileSync('src/content/bank.json', 'utf8'));
const taken = new Set<string>(base.exercises.map((e: any) => e.id));
const titles = new Set<string>(base.exercises.map((e: any) => e.title));
const concepts: Record<string, string> = base.concepts;
const extraConcepts: Record<string, string> = JSON.parse(readFileSync('scripts/author/concepts.json', 'utf8'));
Object.assign(concepts, extraConcepts);

const interviewIds = new Set<string>(JSON.parse(readFileSync('scripts/author/roles.json', 'utf8')).interview);
const seenInterview = new Set<string>();
const out: any[] = []; const problems: string[] = [];
const files = readdirSync('scripts/author/sets').filter((f) => f.endsWith('.mts')).sort();
for (const f of files) {
  const sets: Authored[] = (await import(`./author/sets/${f}`)).default;
  for (const { world: w, items } of sets) {
    for (const it of items) {
      const tag = `${f}:${it.id}`;
      if (taken.has(it.id)) { problems.push(`${tag}: duplicate id`); continue; }
      if (titles.has(it.title)) problems.push(`${tag}: duplicate title`);
      taken.add(it.id); titles.add(it.title);
      const cs = it.needs.split(' ');
      for (const c of cs) if (!concepts[c]) problems.push(`${tag}: unknown concept ${c}`);
      const cols = it.out.split(' ');
      const datasets: any[] = [];
      let bad = false;
      for (let i = 0; i < w.datasets.length; i++) {
        const d = w.datasets[i];
        const r = await run({ sql: it.sql, setupSql: setupSql(w.tables, d.data), mode: 'readonly', sessionKey: null });
        if (r.status !== 'ok') { problems.push(`${tag}: reference failed on dataset ${i}: ${r.message}`); bad = true; break; }
        if (r.columns.length !== cols.length) { problems.push(`${tag}: reference returns ${r.columns.length} columns, out lists ${cols.length}`); bad = true; break; }
        if (r.rows.length > 40) { problems.push(`${tag}: ${r.rows.length} rows on dataset ${i}`); }
        datasets.push({
          id: i === 0 ? 'sample' : `case-${i}`, label: d.label, tags: d.tags, data: d.data,
          expected: r.rows.map((row) => row.map((c) => (typeof c === 'bigint' ? Number(c) : c))),
          ...(it.fails?.[i] ? { hint: it.fails[i] } : {}),
        });
      }
      if (bad) continue;
      if (datasets[0].expected.length === 0) problems.push(`${tag}: empty sample result`);
      const sig = (d: any) => JSON.stringify(d.expected);
      if (datasets.slice(1).every((d) => sig(d) === sig(datasets[0]))) problems.push(`${tag}: hidden datasets add nothing (same result as sample)`);
      const ex: Exercise = {
        id: it.id, title: it.title, prompt: it.ask, difficulty: it.level, area: it.area, role: (interviewIds.has(it.id) ? (seenInterview.add(it.id), 'interview') : (it.role ?? 'independent')) as never,
        concepts: cs, hints: it.hints ?? [], explanation: it.why,
        rules: [`Return ${cols.join(', ')}.`, ...(it.rules ?? []), ...(it.order ? [] : ['Row order does not matter.'])],
        tables: w.tables, columns: cols, compare: { orderBy: it.order ?? null, requireColumnNames: false, tolerance: 1e-9 },
        datasets: datasets as never, reference: it.sql, alternatives: [it.alt], source: 'bank', verified: true,
      };
      for (const [label, sql] of [['reference', it.sql], ['alt', it.alt]] as const) {
        const rep = await evaluate(ex, sql, run);
        if (rep.verdict !== 'accepted') problems.push(`${tag}: ${label} not accepted (${rep.verdict}): ${rep.feedback.join(' ').slice(0, 160)}`);
      }
      for (const [sql, why] of it.wrong ?? []) {
        const rep = await evaluate(ex, sql, run);
        if (rep.verdict === 'accepted') problems.push(`${tag}: WRONG query "${why}" was ACCEPTED, so the datasets do not catch it`);
      }
      const { source: _s, verified: _v, ...raw } = ex as any;
      out.push({ ...raw, family: it.id });
    }
  }
}
for (const id of interviewIds) if (!seenInterview.has(id)) problems.push(`roles.json: unknown id ${id}`);
if (problems.length) { console.log(problems.join('\n')); console.log(`\n${problems.length} problem(s); built ${out.length} OK, nothing written.`); process.exit(1); }
writeFileSync('src/content/bank-extra.json', JSON.stringify({ exercises: out, concepts: extraConcepts }, null, 1));
const c = (f: (e: any) => string) => out.reduce((m: any, e) => ((m[f(e)] = (m[f(e)] || 0) + 1), m), {});
console.log(`wrote ${out.length} questions`, JSON.stringify(c((e) => e.difficulty)), JSON.stringify(c((e) => e.area)));
