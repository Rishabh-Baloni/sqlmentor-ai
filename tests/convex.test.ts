// @vitest-environment edge-runtime
import { convexTest } from 'convex-test';
import { describe, expect, it } from 'vitest';
import { anyApi } from 'convex/server';
import schema from '../convex/schema';
import { LIMITS } from '../convex/limits';

// convex-test locates the functions root through a `_generated` entry; codegen needs a deployment, so stub the marker.
const modules = { ...import.meta.glob(['../convex/memory.ts', '../convex/usage.ts', '../convex/exercises.ts', '../convex/builders.ts', '../convex/limits.ts']), '../convex/_generated/api.js': async () => ({}) } as Record<string, () => Promise<unknown>>;
const api = anyApi;

async function world() {
  const t = convexTest(schema, modules);
  const mk = (isAnonymous: boolean) => t.run(async (ctx) => ctx.db.insert('users', { isAnonymous }));
  const [a, b, signed] = await Promise.all([mk(true), mk(true), mk(false)]);
  const as = (id: string) => t.withIdentity({ subject: `${id}|session1` });
  return { t, a, b, signed, A: as(a), B: as(b), S: as(signed) };
}
const attempt = (over = {}) => ({ exerciseId: 'e1', source: 'bank' as const, verified: true, mode: 'practice' as const, concepts: ['outer'], verdict: 'wrong_answer', solved: false, assisted: false, ...over });

describe('auth and ownership', () => {
  it('rejects every write when not signed in', async () => {
    const { t } = await world();
    await expect(t.mutation(api.memory.recordAttempt, attempt())).rejects.toThrow();
    await expect(t.mutation(api.memory.saveSession, { startedAt: 1, title: 't', summary: 's', concepts: [] })).rejects.toThrow();
    await expect(t.mutation(api.memory.deleteMine, {})).rejects.toThrow();
    await expect(t.mutation(api.exercises.saveGenerated, { hash: 'h', concepts: [], difficulty: 'easy', verified: false, json: '{}' })).rejects.toThrow();
    expect(await t.query(api.memory.context, {})).toBeNull();
    expect(await t.mutation(api.usage.consume, {})).toMatchObject({ ok: false, reason: 'unauthenticated' });
  });
  it('users only ever see their own records', async () => {
    const { A, B } = await world();
    await A.mutation(api.memory.recordAttempt, attempt({ exerciseId: 'secret-A' }));
    await A.mutation(api.memory.saveSession, { startedAt: 5, title: 'A session', summary: 'private', concepts: ['outer'] });
    await A.mutation(api.exercises.saveGenerated, { hash: 'hA', concepts: ['x'], difficulty: 'easy', verified: false, json: '{"a":1}' });
    expect((await B.query(api.memory.seenIds, {})).seen).toEqual([]);
    expect((await B.query(api.memory.sessions, { paginationOpts: { numItems: 10, cursor: null } })).page).toEqual([]);
    expect(await B.query(api.exercises.listGenerated, {})).toEqual([]);
    expect((await B.query(api.memory.context, {}))!.attemptCount).toBe(0);
    expect((await A.query(api.memory.seenIds, {})).seen).toEqual(['secret-A']);
  });
  it('deleteMine removes only the caller\'s data', async () => {
    const { A, B, t } = await world();
    for (let i = 0; i < 3; i++) { await A.mutation(api.memory.recordAttempt, attempt({ exerciseId: `a${i}` })); await B.mutation(api.memory.recordAttempt, attempt({ exerciseId: `b${i}` })); }
    await A.mutation(api.memory.setProfile, { level: 'advanced' });
    let r = await A.mutation(api.memory.deleteMine, {});
    while (!r.done) r = await A.mutation(api.memory.deleteMine, {});
    expect((await A.query(api.memory.seenIds, {})).seen).toEqual([]);
    expect((await B.query(api.memory.seenIds, {})).seen.sort()).toEqual(['b0', 'b1', 'b2']);
    expect(await t.run((ctx) => ctx.db.query('profiles').collect())).toHaveLength(0);
  });
  it('a client-supplied userId is rejected outright (identity comes only from the token)', async () => {
    const { A, b, t } = await world();
    await expect(A.mutation(api.memory.recordAttempt, { ...attempt(), userId: b })).rejects.toThrow(/userId/);
    expect(await t.run((ctx) => ctx.db.query('attempts').collect())).toHaveLength(0);
  });
});

describe('memory evidence', () => {
  it('a skipped question is remembered as seen but never counted as a wrong answer or a failure', async () => {
    const { A } = await world();
    for (let i = 0; i < 3; i++) await A.mutation(api.memory.recordAttempt, attempt({ exerciseId: `s${i}`, verdict: 'skipped', concepts: ['nulls'] }));
    const c = await A.query(api.memory.context, {});
    expect(c!.struggling).toEqual([]);
    const ids = await A.query(api.memory.seenIds, {});
    expect(ids.seen.sort()).toEqual(['s0', 's1', 's2']);
    await A.mutation(api.memory.recordAttempt, attempt({ exerciseId: 'w1', concepts: ['nulls'] }));
    await A.mutation(api.memory.recordAttempt, attempt({ exerciseId: 'w2', concepts: ['nulls'] }));
    expect((await A.query(api.memory.context, {}))!.struggling[0]).toMatchObject({ concept: 'nulls', wrong: 2 });
  });
  it('derives weaknesses only from verified, recorded attempts', async () => {
    const { A } = await world();
    expect((await A.query(api.memory.context, {}))).toMatchObject({ struggling: [], comfortable: [], lastSession: null, lastInterview: null, profile: null });
    for (let i = 0; i < 3; i++) await A.mutation(api.memory.recordAttempt, attempt({ concepts: ['windows'] }));
    for (let i = 0; i < 5; i++) await A.mutation(api.memory.recordAttempt, attempt({ concepts: ['experimental-only'], verified: false }));
    for (let i = 0; i < 2; i++) await A.mutation(api.memory.recordAttempt, attempt({ concepts: ['nulls'], solved: true, verdict: 'accepted' }));
    const c = await A.query(api.memory.context, {});
    expect(c.struggling.map((s: { concept: string }) => s.concept)).toEqual(['windows']);
    expect(c.comfortable.map((s: { concept: string }) => s.concept)).toEqual(['nulls']);
    expect(JSON.stringify(c)).not.toContain('experimental-only');
  });
  it('saving a session twice updates one row, and recall returns it', async () => {
    const { A } = await world();
    await A.mutation(api.memory.saveSession, { startedAt: 10, title: 'Joins', summary: 'first', concepts: ['outer'] });
    await A.mutation(api.memory.saveSession, { startedAt: 10, title: 'Joins', summary: 'second', concepts: ['outer'] });
    const page = (await A.query(api.memory.sessions, { paginationOpts: { numItems: 10, cursor: null } })).page;
    expect(page).toHaveLength(1);
    expect(page[0].summary).toBe('second');
    expect((await A.query(api.memory.context, {})).lastSession.title).toBe('Joins');
  });
  it('enforces retention caps', async () => {
    const { A, t } = await world();
    for (let i = 0; i < LIMITS.maxSessions + 5; i++) await A.mutation(api.memory.saveSession, { startedAt: i, title: `s${i}`, summary: '', concepts: [] });
    expect((await t.run((ctx) => ctx.db.query('sessions').collect())).length).toBeLessThanOrEqual(LIMITS.maxSessions + 1);
  });
});

describe('usage limits', () => {
  it('blocks a burst, then enforces the anonymous daily limit', async () => {
    const { A, t } = await world();
    expect(await A.mutation(api.usage.consume, {})).toMatchObject({ ok: true });
    expect(await A.mutation(api.usage.consume, {})).toMatchObject({ ok: false, reason: 'too_fast' });
    // Age the per-user record to get past the interval and reach the daily cap.
    for (let n = 0; n < LIMITS.anonymousPerDay + 2; n++) {
      await t.run(async (ctx) => { for (const r of await ctx.db.query('usage').collect()) await ctx.db.patch(r._id, { lastAt: 0 }); });
      const r = await A.mutation(api.usage.consume, {});
      if (!r.ok) { expect(r.reason).toBe('user_quota'); return; }
    }
    throw new Error('daily limit never applied');
  });
  it('signed-in users get a larger allowance than anonymous ones', () => expect(LIMITS.signedInPerDay).toBeGreaterThan(LIMITS.anonymousPerDay));
  it('a shared global cap protects the provider quota', async () => {
    const { A, t } = await world();
    await t.run(async (ctx) => { await ctx.db.insert('usage', { key: `global:${new Date().toISOString().slice(0, 10)}`, count: LIMITS.globalPerDay, lastAt: 0 }); });
    expect(await A.mutation(api.usage.consume, {})).toMatchObject({ ok: false, reason: 'global_quota' });
  });
  const today = () => new Date().toISOString().slice(0, 10);
  const age = (t: { run: (f: (c: any) => Promise<void>) => Promise<void> }) => t.run(async (ctx) => { for (const r of await ctx.db.query('usage').collect()) await ctx.db.patch(r._id, { lastAt: 0 }); });
  it('a per-user TOKEN cap stops one visitor from burning the shared quota', async () => {
    const { A, t } = await world();
    expect(await A.mutation(api.usage.consume, {})).toMatchObject({ ok: true });
    await A.mutation(api.usage.addTokens, { tokens: 20_000 }); await A.mutation(api.usage.addTokens, { tokens: 20_000 }); await A.mutation(api.usage.addTokens, { tokens: 20_000 }); await A.mutation(api.usage.addTokens, { tokens: 20_000 }); // 80k exceeds both the anonymous and signed-in token caps
    await age(t);
    expect(await A.mutation(api.usage.consume, {})).toMatchObject({ ok: false, reason: 'user_quota' });
  });
  it('a global TOKEN cap refuses shared-key requests for everyone', async () => {
    const { A, t } = await world();
    await t.run(async (ctx) => { await ctx.db.insert('usage', { key: `global:${today()}`, count: 1, tokens: LIMITS.globalTokensPerDay, lastAt: 0 }); });
    expect(await A.mutation(api.usage.consume, {})).toMatchObject({ ok: false, reason: 'global_quota' });
  });
  it('personal-key requests never touch (or get blocked by) the shared budgets', async () => {
    const { A, t } = await world();
    await t.run(async (ctx) => { await ctx.db.insert('usage', { key: `global:${today()}`, count: LIMITS.globalPerDay, tokens: LIMITS.globalTokensPerDay, lastAt: 0 }); });
    expect(await A.mutation(api.usage.consume, { personal: true })).toMatchObject({ ok: true });
    const g = await t.run(async (ctx) => (await ctx.db.query('usage').collect()).find((r: any) => r.key.startsWith('global:')));
    expect(g!.count).toBe(LIMITS.globalPerDay); // unchanged
  });
  it('personal-key requests still have an infrastructure cap', async () => {
    const { A, t } = await world();
    await t.run(async (ctx) => { await ctx.db.insert('usage', { key: `${(await ctx.db.query('users').first())!._id}:${today()}:p`, count: LIMITS.personalPerDay, lastAt: 0 }); });
    expect(await A.mutation(api.usage.consume, { personal: true })).toMatchObject({ ok: false, reason: 'personal_cap' });
  });
});
