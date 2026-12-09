import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = { token: 'tok' as string | undefined, gate: { ok: true, remaining: 5 } as { ok: boolean; reason?: string; remaining?: number }, streamed: 0, mutations: [] as string[], lastMutationArgs: undefined as unknown };

vi.mock('@convex-dev/auth/nextjs/server', () => ({ convexAuthNextjsToken: async () => state.token }));
vi.mock('convex/nextjs', () => ({
  fetchMutation: async (_ref: unknown, args: unknown, opts: { token?: string }) => { state.mutations.push(opts.token ?? ''); state.lastMutationArgs = args; return state.gate; },
  fetchQuery: async () => null,
}));
vi.mock('ai', async (orig) => {
  const real = await orig<typeof import('ai')>();
  return { ...real, streamText: (opts: { tools: Record<string, unknown>; maxOutputTokens: number; messages: unknown[] }) => { state.streamed++; lastOpts = opts; return { toUIMessageStreamResponse: () => new Response('ok') }; } };
});
let lastOpts: { tools: Record<string, unknown>; maxOutputTokens: number; messages: unknown[]; stopWhen?: unknown; timeout?: unknown } | null = null;

const post = async (body: unknown, raw?: string) => {
  const { POST } = await import('../src/app/api/chat/route');
  return POST(new Request('http://x/api/chat', { method: 'POST', body: raw ?? JSON.stringify(body) }));
};
const msg = { messages: [{ id: '1', role: 'user', parts: [{ type: 'text', text: 'hi' }] }] };

beforeEach(() => { state.token = 'tok'; state.gate = { ok: true, remaining: 5 }; state.streamed = 0; state.mutations = []; process.env.GROQ_API_KEY = 'test-key-not-real'; lastOpts = null; });

describe('POST /api/chat (mocked convex + model; no network)', () => {
  it('503 without a provider key, before anything else', async () => {
    delete process.env.GROQ_API_KEY;
    expect((await post(msg)).status).toBe(503);
    expect(state.mutations).toHaveLength(0);
  });
  it('401 without a verified token, model never called', async () => {
    state.token = undefined;
    expect((await post(msg)).status).toBe(401);
    expect(state.streamed).toBe(0);
  });
  it('400 on malformed bodies and 413 on huge ones', async () => {
    expect((await post(null, 'not json')).status).toBe(400);
    expect((await post({ messages: 'x' })).status).toBe(400);
    expect((await post(null, JSON.stringify({ messages: [{ role: 'user', pad: 'x'.repeat(200_000) }] }))).status).toBe(413);
    expect(state.streamed).toBe(0);
  });
  it.each(['user_quota', 'global_quota', 'too_fast'])('429 on %s and the model is never called', async (reason) => {
    state.gate = { ok: false, reason };
    const r = await post(msg);
    expect(r.status).toBe(429);
    expect((await r.json()).code).toBe(reason);
    expect(state.streamed).toBe(0);
  });
  it('quota is charged with the verified token, then the model is called with bounded settings', async () => {
    const r = await post({ ...msg, appState: { screen: 'exercise' } });
    expect(r.status).toBe(200);
    expect(state.mutations).toEqual(['tok']);
    expect(state.streamed).toBe(1);
    expect(lastOpts!.maxOutputTokens).toBeLessThanOrEqual(2000);
    expect(lastOpts!.stopWhen).toBeDefined();
    expect(lastOpts!.timeout).toBeDefined();
    // Routine turn: only the core teaching tools are sent (generation/interview/profile tools are routed in on demand).
    expect(Object.keys(lastOpts!.tools).sort()).toEqual(['ask_question', 'open_demo', 'recommend_next', 'select_exercise', 'show_steps']);
  });
  it('history is bounded', async () => {
    const many = Array.from({ length: 70 }, (_, i) => ({ id: `${i}`, role: i % 2 ? 'assistant' : 'user', parts: [{ type: 'text', text: 'x' }] }));
    await post({ messages: many });
    expect((lastOpts!.messages as unknown[]).length).toBeLessThanOrEqual(8);
  });

  const withText = (text: string, extra: object = {}) => ({ messages: [{ id: '1', role: 'user', parts: [{ type: 'text', text }] }], ...extra });
  it('routes by intent with no extra model call: wrong-submission feedback gets zero tools on the fast model', async () => {
    await post(withText('[app-event] Submitted an answer: wrong answer (0/3)'));
    expect(Object.keys(lastOpts!.tools)).toEqual([]);
    expect(state.streamed).toBe(1);
  });
  it('fresh-question requests expose only the pattern tool with the normal small budget', async () => {
    await post(withText('Give me a fresh question about window functions'));
    expect(Object.keys(lastOpts!.tools).sort()).toEqual(['pattern_exercise']);
    expect(lastOpts!.maxOutputTokens).toBeLessThan(1000);
  });
  it('a specific custom scenario exposes free-form generation with a larger output budget', async () => {
    await post(withText('Generate a custom question about my bakery business'));
    expect(Object.keys(lastOpts!.tools).sort()).toEqual(['generate_exercise', 'select_exercise']);
    expect(lastOpts!.maxOutputTokens).toBeGreaterThan(1000);
  });
  it('a personal key bypasses the shared server key, charges the personal counter, and a malformed key is refused', async () => {
    delete process.env.GROQ_API_KEY;
    const { POST } = await import('../src/app/api/chat/route');
    const mk = (key: string) => POST(new Request('http://x/api/chat', { method: 'POST', headers: { 'x-groq-key': key }, body: JSON.stringify(msg) }));
    expect((await mk('not-a-key')).status).toBe(400);
    expect(state.streamed).toBe(0);
    expect((await mk('gsk_' + 'a'.repeat(30))).status).toBe(200);
    expect(state.streamed).toBe(1);
    expect(state.lastMutationArgs).toEqual({ personal: true });
  });
});
