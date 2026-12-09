import { convexAuthNextjsToken } from '@convex-dev/auth/nextjs/server';
import { convertToModelMessages, isStepCount, streamText, tool } from 'ai';
import { fetchMutation, fetchQuery } from 'convex/nextjs';
import { z } from 'zod';
import { AI_LIMITS } from '@/ai/config';
import { api } from '@/ai/convexRefs';
import { AppState, buildSystemPrompt, type StudentContext } from '@/ai/prompt';
import { compactHistory, lastUserText } from '@/ai/history';
import { coolingDown, getModel, modelId, noteRateLimit, providerConfigured, type ModelKind } from '@/ai/provider';
import { KEY_FORMAT, KEY_HEADER } from '@/ai/keys';
import { planTurn } from '@/ai/router';
import { TOOL_DESCRIPTIONS, TOOL_SCHEMAS } from '@/ai/tools';

export const runtime = 'nodejs';
export const maxDuration = 60;

const Body = z.object({ messages: z.array(z.record(z.string(), z.unknown())).min(1).max(80), appState: AppState.optional(), noTools: z.boolean().optional() });

const json = (status: number, code: string, message: string) => Response.json({ code, message }, { status });

const REFUSALS: Record<string, [number, string]> = {
  unauthenticated: [401, 'Sign-in is not ready yet. Reload the page.'],
  too_fast: [429, 'Slow down a little: one message at a time.'],
  personal_cap: [429, 'Daily request cap reached for your own key on this server. Try again tomorrow.'],
  user_quota: [429, 'You have used today\'s AI messages. Practice, the SQL workspace and verified questions still work; try again tomorrow.'],
  global_quota: [429, 'The shared free AI quota for today is used up. Practice and the SQL workspace still work; try again later.'],
};

export async function POST(req: Request) {
  const userKey = req.headers.get(KEY_HEADER)?.trim() || undefined;
  if (userKey && !KEY_FORMAT.test(userKey)) return json(400, 'bad_key', 'That does not look like a Groq API key. Check it in Settings.');
  const personal = Boolean(userKey);
  if (!personal && !providerConfigured()) return json(503, 'not_configured', 'The AI provider is not configured on this server.');

  const raw = await req.text();
  if (raw.length > AI_LIMITS.maxBodyBytes) return json(413, 'too_large', 'Message too large.');
  let body: z.infer<typeof Body>;
  try { body = Body.parse(JSON.parse(raw)); } catch { return json(400, 'bad_request', 'Malformed request.'); }

  // Identity comes ONLY from the verified token. Nothing in the body is trusted as an id.
  const token = await convexAuthNextjsToken();
  if (!token) return json(401, 'unauthenticated', REFUSALS.unauthenticated[1]);

  const ctx = (await fetchQuery(api.memory.context, {}, { token })) as StudentContext | null;
  const app = body.appState ?? AppState.parse({});
  // Deterministic routing: which model, which few tools, what budgets. No extra model call.
  const plan = planTurn({ app, lastUserText: lastUserText(body.messages as never), hasProfile: Boolean(ctx?.profile) });
  // The client's single bounded retry after an unusable tool call. A failed custom generation falls back to the cheap verified-pattern tool, never to unverified prose.
  if (body.noTools && plan.reason === 'generation') { plan.tools = ['pattern_exercise']; plan.kind = 'fast'; plan.maxOutputTokens = AI_LIMITS.maxOutputTokens; }

  // Shared mode: skip a model that recently reported an exhausted quota instead of hammering it.
  let kind: ModelKind = plan.kind;
  if (!personal && coolingDown(modelId(kind))) {
    const other: ModelKind = kind === 'fast' ? 'strong' : 'fast';
    if (coolingDown(modelId(other))) return json(429, 'global_quota', REFUSALS.global_quota[1]);
    kind = other;
  }
  const model = getModel(kind, userKey);
  if (!model) return json(503, 'not_configured', 'The AI provider is not configured on this server.');

  const gate = (await fetchMutation(api.usage.consume, personal ? { personal: true } : {}, { token })) as { ok: boolean; reason?: string; remaining?: number };
  if (!gate.ok) {
    const [status, message] = REFUSALS[gate.reason ?? ''] ?? [429, 'AI is unavailable right now.'];
    return json(status, gate.reason ?? 'refused', message);
  }

  const d = TOOL_DESCRIPTIONS;
  const S = TOOL_SCHEMAS;
  // No `execute` on client tools: the browser validates and handles them. Only remember_profile runs here.
  const all = {
    open_demo: tool({ description: d.open_demo, inputSchema: S.open_demo }),
    select_exercise: tool({ description: d.select_exercise, inputSchema: S.select_exercise }),
    pattern_exercise: tool({ description: d.pattern_exercise, inputSchema: S.pattern_exercise }),
    generate_exercise: tool({ description: d.generate_exercise, inputSchema: S.generate_exercise }),
    ask_question: tool({ description: d.ask_question, inputSchema: S.ask_question }),
    show_steps: tool({ description: d.show_steps, inputSchema: S.show_steps }),
    propose_interview: tool({ description: d.propose_interview, inputSchema: S.propose_interview }),
    recommend_next: tool({ description: d.recommend_next, inputSchema: S.recommend_next }),
    remember_profile: tool({
      description: d.remember_profile,
      inputSchema: S.remember_profile,
      execute: async (input) => {
        await fetchMutation(api.memory.setProfile, { level: input.level, goals: input.goals, notes: input.note }, { token });
        return { saved: true };
      },
    }),
  };
  // noTools: the client's single bounded retry after the model produced an unparsable tool call.
  const retryAsPlain = Boolean(body.noTools) && plan.reason !== 'generation';
  const tools = retryAsPlain ? {} : Object.fromEntries(plan.tools.map((n) => [n, all[n]]));

  const history = compactHistory(body.messages as never, AI_LIMITS.historyMessages);
  const id = modelId(kind);
  const result = streamText({
    model,
    system: buildSystemPrompt(ctx, app, { returning: plan.returning, askFirst: plan.askFirst, tools: retryAsPlain ? [] : plan.tools }),
    messages: await convertToModelMessages(history as never, { ignoreIncompleteToolCalls: true }),
    tools,
    stopWhen: isStepCount(AI_LIMITS.maxStepsPerRequest),
    maxOutputTokens: plan.maxOutputTokens,
    maxRetries: 0, // never auto-retry against a possibly exhausted quota
    providerOptions: { groq: { reasoningEffort: plan.effort } },
    timeout: { totalMs: AI_LIMITS.requestTimeoutMs },
    abortSignal: req.signal,
  });

  // Record real token spend for shared-key replies (personal keys spend the learner's own quota, not ours).
  if (!personal) void Promise.resolve(result.totalUsage).then((u) => u?.totalTokens ? fetchMutation(api.usage.addTokens, { tokens: u.totalTokens }, { token }) : undefined).catch(() => undefined);

  return result.toUIMessageStreamResponse({
    // Fixed messages only: provider error text may echo request details, so it is never forwarded or logged.
    onError: (error) => {
      const text = String((error as { message?: string })?.message ?? error);
      if (process.env.AI_DEBUG) console.error('[chat] provider error', (error as { statusCode?: number })?.statusCode, text.replace(/gsk_\w+/g, '[key]').slice(0, 300)); // opt-in, key-scrubbed, dev only
      if (/401|invalid api key|invalid_api_key/i.test(text)) return personal ? 'Groq rejected your API key. Replace or remove it in Settings. The shared AI was not used.' : 'The AI provider returned an error. The SQL workspace and verified practice still work.';
      if (/429|rate.?limit|quota/i.test(text)) {
        if (personal) return 'Your Groq key hit its own rate limit. Try again in a bit, or remove it in Settings to use the shared AI. The SQL workspace still works.';
        noteRateLimit(id, text);
        return 'The shared free AI quota is used up for now. You can keep practising, or add your own free Groq key in Settings for more. The SQL workspace still works.';
      }
      if (/failed to parse tool call|tool_use_failed|failed_generation|not in request\.tools|tool call validation failed/i.test(text)) return 'The AI produced an unusable action.';
      return 'The AI provider returned an error. The SQL workspace and verified practice still work.';
    },
  });
}
