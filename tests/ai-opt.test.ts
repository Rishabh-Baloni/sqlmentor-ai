import { describe, expect, it } from 'vitest';
import { compactHistory } from '../src/ai/history';
import { _resetCooldowns, coolingDown, noteRateLimit, parseRetryMs } from '../src/ai/provider';
import { planTurn } from '../src/ai/router';
import { buildSystemPrompt, AppState } from '../src/ai/prompt';

const plan = (text: string, hasProfile = false) => planTurn({ app: { screen: 'home' }, lastUserText: text, hasProfile });

describe('router (deterministic, no model call)', () => {
  it('teaching turns use the fast model and only core tools', () => {
    const p = plan('Teach me LEFT JOIN');
    expect(p.kind).toBe('fast');
    expect(p.tools).not.toContain('generate_exercise');
    expect(p.tools).not.toContain('propose_interview');
  });
  it('profile tool only when the learner talks about their level and none is stored', () => {
    expect(plan('I am a beginner who struggles with joins').tools).toContain('remember_profile');
    expect(plan('I am a beginner who struggles with joins', true).tools).not.toContain('remember_profile');
  });
  it('fresh-question requests use verified patterns on the fast model', () => {
    const p = plan('can you generate a new question on CTEs');
    expect(p.kind).toBe('fast');
    expect(p.tools).toEqual(['pattern_exercise']);
  });
  it('only a specific custom scenario uses free-form generation on the strong model', () => {
    const p = plan('generate a custom question about my bakery business');
    expect(p.kind).toBe('strong');
    expect(p.tools).toEqual(['generate_exercise', 'select_exercise']);
  });
  it('explicit practice requests expose only the exercise tool (no lecturing)', () => {
    expect(plan('Challenge me with a LEFT JOIN exercise.').tools).toEqual(['select_exercise']);
    expect(plan('this is too easy, make it harder').tools).toEqual(['select_exercise']);
    expect(plan('Teach me LEFT JOIN').tools).toContain('open_demo');
  });
  it('"what should I practise" is a returning-learner turn so stored evidence is used', () => {
    for (const t of ['What should I practise next?', 'Help me revise my weak concepts', 'what are my weak spots']) {
      const p = plan(t);
      expect(p.returning, t).toBe(true);
      expect(p.tools, t).toEqual(['select_exercise']);
    }
  });
  it('teaching for interviews is teaching, not a mock interview', () => {
    const p = plan('Teach me something useful for SQL interviews. Ask me one quick question about my experience first.');
    expect(p.tools).toEqual([]); expect(p.reason).toBe('ask-first'); expect(p.askFirst).toBe(true);
    expect(plan('Teach me something useful for SQL interviews').tools).not.toContain('propose_interview');
  });
  it('real mock-interview requests still route to the interview', () => { expect(plan('I want a mock SQL interview.').tools).toContain('propose_interview'); expect(plan('Interview me').tools).toContain('propose_interview'); });
  it('interview requests expose interview tools only', () => expect(plan('mock interview please').tools).toContain('propose_interview'));
  it('submission feedback needs no tools; a correct solve may pick the next challenge', () => {
    expect(plan('[app-event] Submitted an answer: wrong answer (0/3)')).toMatchObject({ tools: [], kind: 'strong' });
    expect(plan('[app-event] Asked for a small hint')).toMatchObject({ tools: [], kind: 'fast' });
    expect(plan('[app-event] Submitted an answer: correct (3/3)').tools).toEqual(['recommend_next']);
  });
});

describe('history compaction', () => {
  const big = { type: 'tool-ask_question', input: { question: 'What does LEFT JOIN keep?', options: ['a', 'b'], explanation: 'x'.repeat(400) }, output: { shown: true } };
  const msgs = [
    { role: 'user', parts: [{ type: 'text', text: 'hi' }] },
    { role: 'assistant', parts: [{ type: 'step-start' }, { type: 'reasoning', text: 'thinking' }, big, { type: 'text', text: 'ok' }] },
    { role: 'user', parts: [{ type: 'text', text: 'next' }] },
    { role: 'assistant', parts: [big] },
  ];
  it('old tool payloads are dropped (no fake-speech notes); the live message keeps its tool parts', () => {
    const out = compactHistory(msgs, 8);
    const old = JSON.stringify(out[1]);
    expect(old).not.toContain('ask_question');
    expect(old).toContain('ok');
    expect(old).not.toContain('xxxx');
    expect(old).not.toContain('reasoning');
    expect((out[3].parts as { type: string }[])[0].type).toBe('tool-ask_question');
  });
  it('is bounded', () => expect(compactHistory(Array.from({ length: 30 }, () => ({ role: 'user', parts: [{ type: 'text', text: 'x' }] })), 8)).toHaveLength(8));
});

describe('rate-limit cooldown', () => {
  it('parses Groq retry hints and stops hammering an exhausted model', () => {
    _resetCooldowns();
    expect(parseRetryMs('Please try again in 3m38.16s.')).toBeCloseTo(218_160, -2);
    noteRateLimit('m', 'try again in 2m0s', 1000);
    expect(coolingDown('m', 1000 + 60_000)).toBe(true);
    expect(coolingDown('m', 1000 + 130_000)).toBe(false);
  });
});

describe('prompt size', () => {
  it('static prompt stays compact', () => expect(buildSystemPrompt(null, AppState.parse({})).length).toBeLessThan(4000));
});

describe('returning learner', () => {
  const ctx = { profile: null, attemptCount: 2, struggling: [{ concept: 'cardinality', wrong: 2, solved: 0, assisted: 0 }], comfortable: [], lastSession: { title: 't', summary: 'Submitted 2 answers: 0 solved.', concepts: [], endedAt: 1 }, lastInterview: null };
  it('states only stored facts, and only when the learner asks to continue', () => {
    const p = planTurn({ app: { screen: 'home' }, lastUserText: 'Continue learning', hasProfile: false });
    expect(p.returning).toBe(true);
    expect(buildSystemPrompt(ctx, AppState.parse({}), { returning: true })).toContain('[cardinality] (wrong 2, solved 0)');
    expect(buildSystemPrompt(ctx, AppState.parse({}), {})).not.toContain('RETURNING LEARNER');
  });
  it('invents nothing when nothing is stored', () => {
    expect(buildSystemPrompt(null, AppState.parse({}), { returning: true })).not.toContain('RETURNING LEARNER');
    expect(buildSystemPrompt({ ...ctx, struggling: [], lastSession: null, attemptCount: 0 }, AppState.parse({}), { returning: true })).not.toContain('RETURNING LEARNER');
  });
});
