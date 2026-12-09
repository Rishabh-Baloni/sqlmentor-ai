import { describe, expect, it } from 'vitest';
import { BANK } from '../src/content/bank';
import { buildReport, interviewPool, LENGTHS, reportForModel, selectInterview, type Length } from '../src/lib/interview';
import { pickAny, pickExercise, practicePool } from '../src/lib/select';
import { summarize, newLog } from '../src/lib/sessionLog';

const seeded = (seed = 7) => () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);

describe('exercise selection', () => {
  it('finds join exercises for "left join"', () => {
    const e = pickExercise({ concepts: ['left join'], rng: seeded() });
    expect(e).not.toBeNull();
    expect(e!.role).not.toBe('interview');
  });
  it('prefers unseen exercises', () => {
    const first = pickExercise({ concepts: ['window'], rng: seeded(1) })!;
    for (let i = 0; i < 20; i++) expect(pickExercise({ concepts: ['window'], seen: new Set([first.id]), rng: seeded(i + 2) })!.id).not.toBe(first.id);
  });
  it('never offers reserved interview questions in practice', () => {
    expect(practicePool().some((e) => e.role === 'interview' || e.role === 'mastery' || e.role === 'review')).toBe(false);
  });
  it('returns null for nonsense and falls back with pickAny', () => {
    expect(pickExercise({ concepts: ['zzzqqq'] })).toBeNull();
    expect(pickAny({})).not.toBeNull();
  });
});

describe('interview selection', () => {
  it.each(Object.keys(LENGTHS) as Length[])('%s picks the right count of distinct verified questions', (length) => {
    const qs = selectInterview({ length, difficulty: 'mixed', rng: seeded(3) });
    expect(qs).toHaveLength(LENGTHS[length].questions);
    expect(new Set(qs.map((q) => q.id)).size).toBe(qs.length);
    expect(qs.every((q) => q.verified && q.source === 'bank')).toBe(true);
  });
  it('avoids seen questions while unseen ones remain and diversifies topics', () => {
    const pool = interviewPool();
    const seen = new Set(pool.slice(0, 20).map((q) => q.id));
    const qs = selectInterview({ length: 'standard', difficulty: 'mixed', seen, rng: seeded(5) });
    expect(qs.every((q) => !seen.has(q.id))).toBe(true);
    expect(new Set(qs.map((q) => q.area)).size).toBeGreaterThanOrEqual(3);
  });
  it('avoids recent questions', () => {
    const pool = interviewPool();
    const recent = new Set(pool.slice(0, 10).map((q) => q.id));
    expect(selectInterview({ length: 'full', difficulty: 'hard', recent, rng: seeded(9) }).some((q) => recent.has(q.id))).toBe(false);
  });
  it('different seeds give different interviews', () => {
    const a = selectInterview({ length: 'standard', difficulty: 'mixed', rng: seeded(1) }).map((q) => q.id).join();
    const b = selectInterview({ length: 'standard', difficulty: 'mixed', rng: seeded(2) }).map((q) => q.id).join();
    expect(a).not.toBe(b);
  });
});

describe('interview report', () => {
  const qs = selectInterview({ length: 'quick', difficulty: 'mixed', rng: seeded(4) });
  const answers = [
    { exerciseId: qs[0].id, verdict: 'accepted', passed: 3, total: 3, sql: 'x', notes: 'I joined first', skipped: false },
    { exerciseId: qs[1].id, verdict: 'wrong_answer', passed: 1, total: 3, sql: 'y', notes: '', skipped: false },
  ];
  it('scores only from evaluator verdicts; unanswered count as incorrect', () => {
    const r = buildReport(qs, answers, { timedOut: true, usedMs: 1000 });
    expect(r.score).toBe(1);
    expect(r.total).toBe(3);
    expect(r.items[2].answer).toBeNull();
    expect(r.items[2].correct).toBe(false);
  });
  it('model text never contains reference SQL', () => {
    const r = buildReport(qs, answers, { timedOut: false, usedMs: 1 });
    const text = reportForModel(r, [{ title: 't', notes: 'I joined first' }]);
    for (const q of qs) expect(text.includes(q.reference)).toBe(false);
    expect(text).toContain('untrusted');
  });
});

describe('session summary', () => {
  it('only states what happened', () => {
    const l = newLog();
    expect(summarize(l).summary).toBe('Short session.');
    l.attempts.push({ title: 'A', verdict: 'accepted', solved: true, assisted: false, verified: true });
    l.attempts.push({ title: 'B', verdict: 'wrong_answer', solved: false, assisted: false, verified: true });
    expect(summarize(l).summary).toContain('1 solved independently');
    expect(summarize(l).summary).toContain('1 not solved');
  });
  it('bank is large enough for a full interview of unseen questions', () => expect(interviewPool().length).toBeGreaterThanOrEqual(LENGTHS.full.questions * 3));
  it('bank sanity', () => expect(BANK.every((e) => e.datasets.length >= 1)).toBe(true));
});
