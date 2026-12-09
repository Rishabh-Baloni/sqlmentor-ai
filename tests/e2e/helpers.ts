import type { Page, Route } from '@playwright/test';

/**
 * MOCK. These tests stub /api/chat with hand-written AI SDK UI-message streams, so they verify the
 * browser side (tool validation, workspace rendering, SQL engine, evaluator, events) but NOT Groq or Convex.
 */
export type Chunk = Record<string, unknown>;
export const text = (t: string, id = 't1'): Chunk[] => [{ type: 'text-start', id }, { type: 'text-delta', id, delta: t }, { type: 'text-end', id }];
export const tool = (toolName: string, input: unknown, id = `c${Math.random().toString(36).slice(2, 8)}`): Chunk[] => [{ type: 'tool-input-available', toolCallId: id, toolName, input }];
export const stream = (...parts: Chunk[][]) => ({
  status: 200,
  headers: { 'content-type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1', 'cache-control': 'no-cache' },
  body: [{ type: 'start' }, { type: 'start-step' }, ...parts.flat(), { type: 'finish-step' }, { type: 'finish' }].map((c) => `data: ${JSON.stringify(c)}\n\n`).join('') + 'data: [DONE]\n\n',
});

export interface Mock { bodies: { messages: unknown[]; appState?: Record<string, unknown> }[] }

/** Queue of scripted responses; each /api/chat call consumes one. Anything beyond the script gets a plain reply. */
export async function mockChat(page: Page, script: ((body: Mock['bodies'][number]) => ReturnType<typeof stream>)[]): Promise<Mock> {
  const mock: Mock = { bodies: [] };
  await page.route('**/api/chat', async (route: Route) => {
    const body = route.request().postDataJSON();
    mock.bodies.push(body);
    const step = script[mock.bodies.length - 1];
    await route.fulfill(step ? step(body) : stream(text('ok')));
  });
  return mock;
}
