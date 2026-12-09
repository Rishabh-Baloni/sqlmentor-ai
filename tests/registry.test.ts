import { beforeAll, describe, expect, it } from 'vitest';
import { runTool, type RegistryHost } from '../src/ai/registry';
import type { Executor } from '../src/engine/types';
import type { Workspace } from '../src/lib/workspace';
import { directExecutor } from './helpers';

let execute: Executor;
beforeAll(async () => { execute = await directExecutor(); });

function makeHost(over: Partial<RegistryHost> = {}) {
  const calls: { ws: Workspace[]; sugg: unknown[]; saved: unknown[] } = { ws: [], sugg: [], saved: [] };
  const host: RegistryHost = {
    setWorkspace: (w) => calls.ws.push(w), setSuggestions: (s) => calls.sugg.push(s), execute,
    seen: new Set(), recent: new Set(), listGenerated: async () => [], saveGenerated: (g) => calls.saved.push(g),
    failures: { current: 0 }, locked: () => false, ...over,
  };
  return { host, calls };
}

const goodSpec = {
  title: 'Totals per customer', difficulty: 'easy', concepts: ['aggregates'],
  prompt: 'Return each customer with the total of their order amounts, largest total first.', rules: [],
  tables: [{ name: 'orders', columns: [{ name: 'id', type: 'INTEGER', primaryKey: true }, { name: 'customer', type: 'TEXT' }, { name: 'amount', type: 'INTEGER' }] }],
  sample: { orders: [[1, 'ann', 10], [2, 'bob', 5], [3, 'ann', 7], [4, 'cy', 9]] },
  reference: 'SELECT customer, SUM(amount) AS total FROM orders GROUP BY customer ORDER BY total DESC',
  orderBy: [1], expectedSample: [['ann', 17], ['cy', 9], ['bob', 5]], hints: [], explanation: 'Group and sum.',
};

describe('pattern_exercise', () => {
  it('opens a VERIFIED, pattern-built exercise matched to the topic, never reserved for interviews', async () => {
    const { host, calls } = makeHost();
    const r = await runTool('pattern_exercise', { topic: ['running', 'total'], theme: 'fleet', reason: 'Running totals on trips' }, host);
    expect(r.ok).toBe(true);
    const w = calls.ws[0] as Extract<Workspace, { kind: 'exercise' }>;
    expect(w.exercise.pattern).toBe('running-total');
    expect(w.exercise.verified).toBe(true);
    expect(w.exercise.prompt).toMatch(/trip/i);
    expect(w.exercise.role).toBe('generated');
  });
  it('rejects an unknown pattern id before anything opens', async () => {
    const { host, calls } = makeHost();
    expect((await runTool('pattern_exercise', { pattern: 'nope', reason: 'x' }, host)).ok).toBe(false);
    expect(calls.ws).toHaveLength(0);
  });
});

describe('tool registry (allowlist + validation)', () => {
  it('rejects unknown tools', async () => {
    const { host, calls } = makeHost();
    for (const n of ['rm_rf', 'eval', 'run_sql', '__proto__', 'constructor', 'toString']) expect((await runTool(n, {}, host)).ok).toBe(false);
    expect(calls.ws).toHaveLength(0);
  });
  it('rejects invalid input and does not touch the UI', async () => {
    const { host, calls } = makeHost();
    expect((await runTool('open_demo', { demoId: 'nope' }, host)).ok).toBe(false);
    expect((await runTool('open_demo', 'string', host)).ok).toBe(false);
    expect((await runTool('ask_question', { question: 'q?????', options: ['a', 'b'], correctIndex: 3, explanation: '', concept: 'x' }, host)).ok).toBe(false);
    expect((await runTool('propose_interview', { length: 'forever', difficulty: 'mixed' }, host)).ok).toBe(false);
    expect(calls.ws).toHaveLength(0);
  });
  it('rejects model attempts to run a server tool client-side', async () => expect((await runTool('remember_profile', { level: 'advanced' }, makeHost().host)).ok).toBe(false));
  it('opens demos', async () => {
    const { host, calls } = makeHost();
    expect((await runTool('open_demo', { demoId: 'joins', variantId: 'left' }, host)).ok).toBe(true);
    expect(calls.ws[0]).toMatchObject({ kind: 'demo', demoId: 'joins', variantId: 'left' });
  });
  it('select_exercise never returns solutions to the model and avoids seen', async () => {
    const { host, calls } = makeHost();
    const r = await runTool('select_exercise', { concepts: ['left join'], reason: 'practice' }, host);
    expect(r.ok).toBe(true);
    expect(JSON.stringify(r)).not.toMatch(/SELECT/i);
    expect(calls.ws[0].kind).toBe('exercise');
  });
  it('propose_interview only proposes (no start)', async () => {
    const { host, calls } = makeHost();
    await runTool('propose_interview', { length: 'quick', difficulty: 'mixed' }, host);
    expect(calls.ws[0].kind).toBe('interview-confirm');
  });
  it('a running interview cannot be replaced by the model', async () => {
    const { host, calls } = makeHost({ locked: () => true });
    expect((await runTool('open_demo', { demoId: 'joins' }, host)).ok).toBe(false);
    expect((await runTool('select_exercise', { concepts: ['join'], reason: 'x' }, host)).ok).toBe(false);
    expect(calls.ws).toHaveLength(0);
  });
  it('generate_exercise: valid spec opens an EXPERIMENTAL exercise and is saved', async () => {
    const { host, calls } = makeHost();
    const r = await runTool('generate_exercise', { exercise: goodSpec, reason: 'fresh' }, host);
    expect(r.ok).toBe(true);
    const ws = calls.ws[0];
    expect(ws.kind === 'exercise' && ws.exercise.verified).toBe(false);
    expect(calls.saved).toHaveLength(1);
    expect((calls.saved[0] as { verified: boolean }).verified).toBe(false);
  });
  it('generate_exercise: bad spec is rejected with reasons, then bounded retries fall back to a verified exercise', async () => {
    const { host, calls } = makeHost();
    const bad = { ...goodSpec, reference: 'SELECT nope FROM orders' };
    const first = await runTool('generate_exercise', { exercise: bad, reason: 'x' }, host);
    expect(first.ok).toBe(false);
    expect(calls.ws).toHaveLength(0);
    const second = await runTool('generate_exercise', { exercise: bad, reason: 'x' }, host);
    expect(second.ok).toBe(true);
    const ws = calls.ws[0];
    expect(ws.kind === 'exercise' && ws.exercise.verified && ws.exercise.source === 'bank').toBe(true);
    expect(JSON.stringify(second)).toContain('fallback');
  });
  it('reuses a saved generated exercise (re-validated) when the bank match is already seen', async () => {
    const { host, calls } = makeHost({ listGenerated: async () => [{ json: JSON.stringify(goodSpec), concepts: ['aggregates'] }] });
    const r = await runTool('select_exercise', { concepts: ['aggregates'], reason: 'again' }, { ...host, seen: new Set(Array.from({ length: 400 }, (_, i) => `x${i}`)) });
    expect(r.ok).toBe(true);
    expect(calls.ws).toHaveLength(1);
  });
});
