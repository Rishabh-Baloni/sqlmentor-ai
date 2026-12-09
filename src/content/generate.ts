import { z } from 'zod';
import type { Executor } from '../engine/types';
import { setupSql } from './setupSql';
import type { Cell } from '../engine/types';
import type { Dataset, Exercise } from './types';

const ident = z.string().regex(/^[a-z][a-z0-9_]{0,30}$/, 'identifiers must be lowercase snake_case');
const cell = z.union([z.number().finite(), z.string().max(60), z.null()]);

/**
 * What the model must produce (kept small on purpose: every field costs tokens).
 * Hidden evaluation datasets are NOT written by the model; deriveDatasets() builds them deterministically.
 * Expected output is NOT trusted from the model: it is computed by running `reference`.
 */
export const GeneratedSpec = z.object({
  title: z.string().min(3).max(80),
  difficulty: z.enum(['easy', 'medium', 'hard']),
  concepts: z.array(z.string().min(2).max(60)).min(1).max(8),
  prompt: z.string().min(20).max(600),
  rules: z.array(z.string().max(300)).max(10).default([]),
  tables: z.array(z.object({
    name: ident,
    columns: z.array(z.object({ name: ident, type: z.enum(['INTEGER', 'REAL', 'TEXT']), primaryKey: z.boolean().optional(), notNull: z.boolean().optional() })).min(1).max(7),
  })).min(1).max(3),
  /** The visible sample data per table. PREFERRED compact form: one string per table, rows split by ';', cells by ',', '~' for NULL (no commas inside text). Row arrays are also accepted. 3-8 rows per table. */
  sample: z.record(z.string(), z.union([z.string().max(1500), z.array(z.array(cell).max(7)).max(10)])),
  reference: z.string().min(10).max(900),
  /** Column positions (0-based) the result must be sorted by, or null when row order does not matter. */
  orderBy: z.array(z.number().int().min(0).max(6)).max(3).nullable().default(null),
  /** The model's own statement of the sample's expected rows; must match the reference's actual output (consistency check). */
  expectedSample: z.union([z.string().max(1500), z.array(z.array(cell)).max(15)]),
  hints: z.array(z.string().max(300)).max(8).default([]),
  explanation: z.string().max(600).default(''),
});
export type GeneratedSpec = z.infer<typeof GeneratedSpec>;
type Normalised = Omit<GeneratedSpec, 'sample' | 'expectedSample'> & { sample: Record<string, (number | string | null)[][]>; expectedSample: (number | string | null)[][] };

/** Compact strings are far less error-prone for a model than nested JSON arrays; they are parsed here against the declared column types. */
function normalise(spec: GeneratedSpec): { ok: true; spec: Normalised } | { ok: false; reason: string } {
  const split = (text: string) => (text.trim() ? text.split(';').map((r) => r.split(',').map((c) => c.trim())) : []);
  const sample: Normalised['sample'] = {};
  for (const [name, v] of Object.entries(spec.sample)) {
    if (typeof v !== 'string') { sample[name] = v as never; continue; }
    const t = spec.tables.find((x) => x.name === name);
    if (!t) return { ok: false, reason: `sample for unknown table ${name}` };
    const rows = split(v);
    for (const r of rows) if (r.length !== t.columns.length) return { ok: false, reason: `sample row "${r.join(',').slice(0, 40)}" for ${name} needs ${t.columns.length} values` };
    sample[name] = rows.map((r) => r.map((c, i) => (c === '~' ? null : t.columns[i].type === 'TEXT' ? c : Number.isFinite(Number(c)) ? Number(c) : c)));
  }
  const expectedSample = typeof spec.expectedSample === 'string'
    ? split(spec.expectedSample).map((r) => r.map((c) => (c === '~' ? null : /^-?\d+(\.\d+)?$/.test(c) ? Number(c) : c)))
    : spec.expectedSample;
  return { ok: true, spec: { ...spec, sample, expectedSample } };
}

export type Validation = { ok: true; exercise: Exercise; hash: string } | { ok: false; reasons: string[] };

const same = (a: Cell, b: unknown) => (typeof a === 'bigint' ? Number(a) === b : a === b || (typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) < 1e-9));

function hashOf(spec: GeneratedSpec): string {
  let h = 5381;
  for (const ch of spec.title + spec.reference + spec.prompt) h = ((h << 5) + h + ch.charCodeAt(0)) | 0;
  return `g${(h >>> 0).toString(36)}`;
}

type Rows = Record<string, Cell[][] | (number | string | null)[][]>;
type Tbl = GeneratedSpec['tables'][number];

/**
 * Deterministic hidden datasets built from the sample: NULLs in optional columns, duplicated rows, and
 * "parent rows with no children". The reference is run on each; datasets it cannot run on are dropped.
 */
export function deriveDatasets(tables: Tbl[], sample: Rows): { label: string; data: Record<string, (number | string | null)[][]> }[] {
  const clone = () => Object.fromEntries(tables.map((t) => [t.name, ((sample[t.name] ?? []) as (number | string | null)[][]).map((r) => [...r])]));
  const out: { label: string; data: Record<string, (number | string | null)[][]> }[] = [];

  const nulls = clone(); let nulled = 0;
  for (const t of tables) nulls[t.name].forEach((row, ri) => t.columns.forEach((c, ci) => {
    if (!c.notNull && !c.primaryKey && ri % 3 === 1 && row[ci] !== null) { row[ci] = null; nulled++; }
  }));
  if (nulled) out.push({ label: 'edge case: missing (NULL) values', data: nulls });

  const dup = clone(); let added = 0;
  for (const t of tables) {
    const rows = dup[t.name]; const pk = t.columns.findIndex((c) => c.primaryKey);
    const maxNum = pk >= 0 ? Math.max(0, ...rows.map((r) => Number(r[pk]) || 0)) : 0;
    rows.slice(0, 2).forEach((r, i) => {
      const copy = [...r];
      if (pk >= 0) copy[pk] = t.columns[pk].type === 'TEXT' ? `${r[pk]}_dup` : maxNum + i + 1;
      rows.push(copy); added++;
    });
  }
  if (added) out.push({ label: 'edge case: repeated values and ties', data: dup });

  if (tables.length > 1) {
    const lone = clone();
    for (const t of tables.slice(1)) lone[t.name] = [];
    out.push({ label: 'edge case: rows with no matches', data: lone });
  }
  return out;
}

/**
 * Steps 1-8 of the generation checklist. Structure is already parsed by Zod; here we check references,
 * dataset integrity, run the reference in the isolated engine on EVERY dataset, and cross-check the sample.
 * Even when everything passes the exercise is only ever `verified:false` (experimental): successful
 * execution does not prove the SQL answers the sentence.
 */
export async function validateGenerated(input: unknown, execute: Executor): Promise<Validation> {
  const parsed = GeneratedSpec.safeParse(input);
  if (!parsed.success) return { ok: false, reasons: parsed.error.issues.slice(0, 5).map((i) => `${i.path.join('.')}: ${i.message}`) };
  const norm = normalise(parsed.data);
  if (!norm.ok) return { ok: false, reasons: [norm.reason] };
  // Model-facing limits are generous (the provider rejects a whole call over a count); trim here instead.
  const spec = { ...norm.spec, concepts: norm.spec.concepts.slice(0, 3), rules: norm.spec.rules.slice(0, 4), hints: norm.spec.hints.slice(0, 2), explanation: norm.spec.explanation.slice(0, 300) };
  const reasons: string[] = [];

  const tableNames = new Set(spec.tables.map((t) => t.name));
  if (tableNames.size !== spec.tables.length) reasons.push('duplicate table names');
  for (const t of spec.tables) {
    const names = t.columns.map((c) => c.name);
    if (new Set(names).size !== names.length) reasons.push(`duplicate column in ${t.name}`);
  }
  if (!/^\s*(select|with)\b/i.test(spec.reference)) reasons.push('reference must be a single SELECT/WITH query');

  // Dataset integrity: tables exist, row width, types, NOT NULL.
  [{ label: 'sample', data: spec.sample }].forEach((d, di) => {
    for (const name of Object.keys(d.data)) if (!tableNames.has(name)) reasons.push(`dataset ${di}: unknown table ${name}`);
    for (const t of spec.tables) {
      const rows = d.data[t.name] ?? [];
      if (rows.length === 0 && di === 0) reasons.push(`sample dataset has no rows for ${t.name}`);
      rows.forEach((row, ri) => {
        if (row.length !== t.columns.length) return void reasons.push(`dataset ${di} ${t.name} row ${ri}: expected ${t.columns.length} values`);
        row.forEach((val, ci) => {
          const col = t.columns[ci];
          if (val === null) { if (col.notNull || col.primaryKey) reasons.push(`dataset ${di} ${t.name}.${col.name} is NOT NULL`); return; }
          if (col.type === 'TEXT' && typeof val !== 'string') reasons.push(`dataset ${di} ${t.name}.${col.name} must be text`);
          if (col.type !== 'TEXT' && typeof val !== 'number') reasons.push(`dataset ${di} ${t.name}.${col.name} must be a number`);
          if (col.type === 'INTEGER' && typeof val === 'number' && !Number.isInteger(val)) reasons.push(`dataset ${di} ${t.name}.${col.name} must be an integer`);
        });
      });
    }
  });
  if (reasons.length) return { ok: false, reasons: reasons.slice(0, 6) };

  // Execute the reference on the sample plus the derived hidden datasets to compute expected results.
  const datasets: Dataset[] = [];
  let sampleOut: { columns: string[]; rows: Cell[][] } | null = null;
  const plan = [{ label: 'the sample data', data: spec.sample as Rows }, ...deriveDatasets(spec.tables, spec.sample as Rows)];
  for (let i = 0; i < plan.length; i++) {
    const d = plan[i];
    const out = await execute({ sql: spec.reference, setupSql: setupSql(spec.tables, d.data as never), mode: 'readonly', sessionKey: null });
    if (out.status !== 'ok') {
      if (i === 0) return { ok: false, reasons: [`reference failed on the sample: ${out.message}`] };
      continue; // a derived dataset the reference cannot run on is dropped, not fatal
    }
    if (out.truncated || out.rows.length > 50) { if (i === 0) return { ok: false, reasons: ['reference result too large'] }; continue; }
    if (i === 0) {
      if (out.columns.some((c) => !/^[a-z][a-z0-9_]{0,30}$/.test(c))) return { ok: false, reasons: [`alias every output column in lowercase snake_case (got ${out.columns.join(', ')})`] };
      sampleOut = out;
    } else if (out.columns.join(',') !== sampleOut!.columns.join(',')) continue;
    datasets.push({
      id: `d${i}`, label: d.label, tags: [], data: d.data as never,
      expected: out.rows.map((r) => r.map((c) => (typeof c === 'bigint' ? Number(c) : c instanceof Uint8Array ? null : c))),
    });
  }
  const outputColumns = sampleOut!.columns;
  if (datasets.length < 2) return { ok: false, reasons: ['no hidden evaluation dataset could be derived'] };
  if (spec.orderBy && spec.orderBy.some((p) => p >= outputColumns.length)) return { ok: false, reasons: ['orderBy refers to a missing output column'] };
  if (sampleOut!.rows.length === 0) return { ok: false, reasons: ['the sample result is empty, which teaches nothing'] };

  // Consistency: the model's stated sample answer must equal what the reference actually produced.
  const got = sampleOut!.rows;
  const consistent = spec.expectedSample.length === got.length &&
    (spec.orderBy ? spec.expectedSample.every((r, i) => r.length === got[i].length && r.every((v, j) => same(got[i][j], v))) :
      spec.expectedSample.every((r) => got.some((g) => g.length === r.length && g.every((v, j) => same(v, r[j])))));
  if (!consistent) return { ok: false, reasons: ['the stated sample output does not match what the reference query returns'] };

  // Edge-case sanity: hidden data must actually differ from the sample result.
  const sig = (d: Dataset) => JSON.stringify(d.expected);
  if (datasets.slice(1).every((d) => sig(d) === sig(datasets[0]))) return { ok: false, reasons: ['hidden datasets give the same result as the sample, so they test nothing extra'] };

  const hash = hashOf(spec);
  const exercise: Exercise = {
    id: hash, title: spec.title, prompt: spec.prompt, difficulty: spec.difficulty, area: null, role: 'generated',
    concepts: spec.concepts, hints: spec.hints, explanation: spec.explanation, rules: spec.rules,
    tables: spec.tables, columns: outputColumns,
    compare: { orderBy: spec.orderBy, requireColumnNames: false, tolerance: 1e-6 },
    datasets: datasets as Exercise['datasets'], reference: spec.reference, alternatives: [],
    source: 'generated', verified: false,
  };
  return { ok: true, exercise, hash };
}
