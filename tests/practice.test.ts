import { describe, expect, it } from 'vitest';
import { buildQueue, parsePracticeRequest, runSummary } from '../src/lib/practice';
import { practicePool } from '../src/lib/select';
import { interviewPool } from '../src/lib/interview';

const none = { seen: new Set<string>(), solved: new Set<string>(), failed: new Set<string>(), recent: new Set<string>() };

describe('parsePracticeRequest', () => {
  it('reads count, difficulty and topic', () => {
    expect(parsePracticeRequest('Give me 10 medium JOIN questions')).toMatchObject({ count: 10, difficulty: 'medium', label: 'medium joins' });
    expect(parsePracticeRequest('20 questions on window functions')).toMatchObject({ count: 20, label: 'window functions' });
    expect(parsePracticeRequest('practice NULL handling')?.concepts).toContain('nulls');
    expect(parsePracticeRequest('Challenge me')).toMatchObject({ count: 1 });
    expect(parsePracticeRequest('5 easy string exercises')).toMatchObject({ count: 5, difficulty: 'easy' });
  });
  it('leaves everything else to the AI', () => {
    expect(parsePracticeRequest('Generate 5 new questions about joins')).toBeNull();
    expect(parsePracticeRequest('I want a mock interview')).toBeNull();
    expect(parsePracticeRequest('What is a LEFT JOIN?')).toBeNull();
    expect(parsePracticeRequest('Why does my query return questions twice')).toBeNull();
  });
});

describe('buildQueue', () => {
  it('returns the requested number of on-topic practice questions, borrowing reserved ones only for thin topics', () => {
    for (const label of ['join', 'null', 'window', 'date', 'string', 'duplicate', 'correlated', 'cte', 'top n', 'aggregate']) {
      const req = parsePracticeRequest(`give me 10 ${label} questions`)!;
      const q = buildQueue(req, none);
      expect(q.length, label).toBe(10);
      expect(new Set(q.map((e) => e.id)).size).toBe(10);
      for (const e of q) { expect(practicePool().includes(e) || interviewPool().includes(e)).toBe(true); expect(e.concepts.some((c) => req.concepts.includes(c)), `${label}:${e.id}`).toBe(true); }
    }
  });
  it('never touches reserved questions when the topic has enough practice questions', () => {
    const q = buildQueue(parsePracticeRequest('10 aggregation questions')!, none);
    expect(q.every((e) => practicePool().includes(e))).toBe(true);
  });
  it('honours difficulty when enough exist and prefers unseen and failed over solved', () => {
    const req = parsePracticeRequest('10 medium join questions')!;
    expect(buildQueue(req, none).every((e) => e.difficulty === 'medium')).toBe(true);
    const first = buildQueue(req, none, () => 0.5).map((e) => e.id);
    const h = { ...none, seen: new Set(first), solved: new Set(first.slice(0, 5)), failed: new Set(first.slice(5)) };
    const again = buildQueue(req, h, () => 0.5).map((e) => e.id);
    expect(again.filter((id) => first.includes(id)).length).toBeLessThan(5);
  });
  it('summarises only what happened', () => {
    const s = runSummary('joins', [{ id: 'a', title: 'A', concepts: ['outer'], outcome: 'solved', attempts: 1 }, { id: 'b', title: 'B', concepts: ['antijoin'], outcome: 'helped', attempts: 3 }], 3, 1);
    expect(s.text).toContain('2 of 3');
    expect(s.text).toContain('AI help used 1 time');
    expect(s.weak).toEqual(['antijoin']);
  });
});

describe('conversation is not a practice request', () => {
  it('teach / ask-first requests are left to the companion', () => {
    expect(parsePracticeRequest('Teach me something useful for SQL interviews. Ask me one quick question about my experience first.')).toBeNull();
    expect(parsePracticeRequest('Teach me joins')).toBeNull();
    expect(parsePracticeRequest('give me 3 easy join questions')).not.toBeNull();
  });
});
