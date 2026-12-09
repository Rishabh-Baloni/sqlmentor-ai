import { beforeAll, describe, expect, it } from 'vitest';
import { BANK } from '../src/content/bank';
import { DEMOS } from '../src/content/demos';
import { deriveDatasets, validateGenerated } from '../src/content/generate';
import { setupSql } from '../src/content/setupSql';
import type { Executor } from '../src/engine/types';
import { evaluate } from '../src/grading/evaluate';
import { directExecutor } from './helpers';

let run: Executor;
beforeAll(async () => { run = await directExecutor(); });

describe('demos', () => {
  for (const demo of DEMOS) {
    it(`${demo.id}: every variant and highlight query runs`, async () => {
      expect(demo.predict.answer).toBeLessThan(demo.predict.options.length);
      const setup = setupSql(demo.tables, demo.data);
      for (const v of demo.variants) {
        const r = await run({ sql: v.sql, setupSql: setup, mode: 'readonly', sessionKey: null });
        expect(r.status, `${demo.id}/${v.id}: ${r.status === 'error' ? r.message : ''}`).toBe('ok');
        for (const [t, q] of Object.entries(v.used ?? {})) {
          expect(demo.tables.some((x) => x.name === t)).toBe(true);
          const u = await run({ sql: q, setupSql: setup, mode: 'readonly', sessionKey: null });
          expect(u.status, `${demo.id}/${v.id}/${t}`).toBe('ok');
        }
      }
    });
  }
});

describe('verified bank', () => {
  it('has exercises', () => expect(BANK.length).toBeGreaterThan(100));
  it('every reference and alternative is accepted by the deterministic evaluator', async () => {
    const bad: string[] = [];
    for (const e of BANK) {
      for (const sql of [e.reference, ...e.alternatives]) {
        const r = await evaluate(e, sql, run);
        if (r.verdict !== 'accepted') bad.push(`${e.id}: ${r.verdict}`);
      }
    }
    expect(bad).toEqual([]);
  });
  it('rejects a wrong answer by results, not text', async () => {
    const e = BANK.find((x) => x.id === 'iv-current-seniors')!;
    const wrong = await evaluate(e, 'SELECT name, age FROM patients', run);
    expect(wrong.verdict).toBe('wrong_answer');
    const equivalent = e.reference.replace(/\s+/g, '  ') + ' ';
    expect((await evaluate(e, equivalent, run)).verdict).toBe('accepted');
  });
});

const goodSpec = () => ({
  title: 'Customers with big orders', difficulty: 'easy', concepts: ['aggregates'],
  prompt: 'Return each customer and the total amount of their orders, highest total first.',
  rules: [],
  tables: [{ name: 'orders', columns: [{ name: 'id', type: 'INTEGER', primaryKey: true }, { name: 'customer', type: 'TEXT' }, { name: 'amount', type: 'INTEGER' }] }],
  sample: { orders: [[1, 'ann', 10], [2, 'bob', 5], [3, 'ann', 7], [4, 'cy', 9]] } as Record<string, unknown[][]>,
  reference: 'SELECT customer, SUM(amount) AS total FROM orders GROUP BY customer ORDER BY total DESC',
  orderBy: [1],
  expectedSample: [['ann', 17], ['cy', 9], ['bob', 5]], hints: [], explanation: 'Group by customer and sum.',
});

describe('generated exercise validation', () => {
  it('accepts a consistent spec but never marks it verified', async () => {
    const v = await validateGenerated(goodSpec(), run);
    expect(v.ok).toBe(true);
    if (v.ok) { expect(v.exercise.verified).toBe(false); expect(v.exercise.source).toBe('generated'); }
  });
  it('rejects malformed structure', async () => expect((await validateGenerated({ title: 'x' }, run)).ok).toBe(false));
  it('rejects a reference that errors', async () => {
    const s = goodSpec(); s.reference = 'SELECT nope FROM orders';
    expect((await validateGenerated(s, run)).ok).toBe(false);
  });
  it('rejects data for an unknown table', async () => {
    const s = goodSpec(); s.sample.ghost = [[1]];
    expect((await validateGenerated(s, run)).ok).toBe(false);
  });
  it('rejects wrong row width and type', async () => {
    const s = goodSpec(); s.sample.orders = [[1, 'ann']];
    expect((await validateGenerated(s, run)).ok).toBe(false);
  });
  it('rejects a stated sample that disagrees with the reference', async () => {
    const s = goodSpec(); s.expectedSample = [['ann', 99]];
    const v = await validateGenerated(s, run);
    expect(v.ok).toBe(false);
  });
  it('derives hidden edge-case datasets in code, not from the model', async () => {
    const v = await validateGenerated(goodSpec(), run);
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.exercise.datasets.length).toBeGreaterThanOrEqual(3); // sample + NULL + repeats
    expect(v.exercise.datasets.map((d) => d.label).join('|')).toMatch(/NULL/);
    const d = deriveDatasets(goodSpec().tables as never, goodSpec().sample as never);
    expect(d.length).toBeGreaterThan(0);
  });
  it('rejects output columns that are not aliased in snake_case', async () => {
    const s = goodSpec(); s.reference = 'SELECT customer, SUM(amount) FROM orders GROUP BY customer ORDER BY 2 DESC';
    expect((await validateGenerated(s, run)).ok).toBe(false);
  });
  it('rejects non-SELECT references', async () => {
    const s = goodSpec(); s.reference = 'DELETE FROM orders';
    expect((await validateGenerated(s, run)).ok).toBe(false);
  });
});

describe('expanded bank', () => {
  it('has unique ids and titles and every concept is named', async () => {
    const { CONCEPT_NAMES } = await import('../src/content/bank');
    expect(new Set(BANK.map((e) => e.id)).size).toBe(BANK.length);
    expect(new Set(BANK.map((e) => e.title.toLowerCase())).size).toBe(BANK.length);
    for (const e of BANK) for (const c of e.concepts) expect(CONCEPT_NAMES[c], `${e.id}:${c}`).toBeTruthy();
  });
  it('has the agreed size, mix and enough reserved interview questions at every level', async () => {
    const { interviewPool } = await import('../src/lib/interview');
    const { practicePool } = await import('../src/lib/select');
    expect(BANK.length).toBeGreaterThanOrEqual(290);
    expect(BANK.length).toBeLessThanOrEqual(310);
    const iv = interviewPool();
    for (const d of ['easy', 'medium', 'hard'] as const) expect(iv.filter((e) => e.difficulty === d).length, d).toBeGreaterThanOrEqual(d === 'easy' ? 20 : 30);
    expect(practicePool().length).toBeGreaterThanOrEqual(150);
    expect(new Set(iv.map((e) => e.id)).size + practicePool().length).toBeLessThanOrEqual(BANK.length);
  });
  it('gives every exercise a visible sample plus differing hidden data', () => {
    for (const e of BANK) {
      expect(e.datasets.length, e.id).toBeGreaterThanOrEqual(2);
      expect(JSON.stringify(e.datasets[0].data), e.id).not.toBe(JSON.stringify(e.datasets[1].data));
    }
  });
});

describe('interview follow-ups', () => {
  it('are well formed, and every interview question gets a concept-matched follow-up', async () => {
    const { ALL_FOLLOWUPS, followupFor } = await import('../src/content/followups');
    const { interviewPool } = await import('../src/lib/interview');
    expect(ALL_FOLLOWUPS.filter((f) => f.runChecked).length).toBe(8 - 3); // the 5 SQL-checked iv items (3 theory items have no SQL to run)
    for (const fu of ALL_FOLLOWUPS) { expect(fu.options.length).toBeGreaterThanOrEqual(2); expect(new Set(fu.options).size).toBe(fu.options.length); expect(fu.correctIndex).toBeLessThan(fu.options.length); }
    const kinds = new Set<string>();
    for (const e of interviewPool()) { const fu = followupFor(e, new Set()); kinds.add(fu.kind); expect(fu.question.length).toBeGreaterThan(10); }
    for (const k of ['nulls', 'duplicates', 'ties', 'alternative', 'why']) expect(kinds.has(k), k).toBe(true);
  });
});

describe('free-form generation: compact sample strings', () => {
  it('accepts the compact string form for sample and expectedSample and still validates by execution', async () => {
    const { directExecutor } = await import('./helpers');
    const run = await directExecutor();
    const spec = {
      title: 'Totals per customer', difficulty: 'easy', concepts: ['aggregates'],
      prompt: 'Return each customer with the total of their order amounts, largest total first.',
      tables: [{ name: 'orders', columns: [{ name: 'id', type: 'INTEGER', primaryKey: true }, { name: 'customer', type: 'TEXT' }, { name: 'amount', type: 'INTEGER' }] }],
      sample: { orders: '1,ann,10;2,bob,5;3,ann,7;4,cy,9' },
      reference: 'SELECT customer, SUM(amount) AS total FROM orders GROUP BY customer ORDER BY total DESC',
      orderBy: [1], expectedSample: 'ann,17;cy,9;bob,5',
    };
    const v = await validateGenerated(spec, run);
    expect(v.ok).toBe(true);
    const bad = await validateGenerated({ ...spec, sample: { orders: '1,ann;2,bob' } }, run);
    expect(bad.ok).toBe(false);
  });
});
