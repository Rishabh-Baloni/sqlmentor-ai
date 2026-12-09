import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExecutionClient, type WorkerLike } from '../src/engine/client';
import { parseFromWorker, type ToWorker } from '../src/engine/protocol';
import type { ExecRequest } from '../src/engine/types';

class FakeWorker implements WorkerLike {
  sent: ToWorker[] = [];
  terminated = false;
  onmessage: WorkerLike['onmessage'] = null;
  onerror: WorkerLike['onerror'] = null;
  /** Handler captured so a late message can be delivered after termination. */
  handler: WorkerLike['onmessage'] = null;
  postMessage(message: ToWorker) {
    this.sent.push(message);
  }
  terminate() {
    this.terminated = true;
  }
  emit(data: unknown) {
    this.handler ??= this.onmessage;
    this.onmessage?.({ data });
  }
  ready() {
    this.handler = this.onmessage;
    this.emit({ type: 'ready', sqliteVersion: '3.x' });
  }
  answer(id: number, value: string) {
    this.emit({ type: 'result', id, reply: { status: 'ok', columns: ['v'], rows: [[value]], truncated: null, changes: 0, elapsedMs: 1 } });
  }
}

const request: ExecRequest = { sql: 'select 1', setupSql: '', mode: 'readonly', sessionKey: null };
let workers: FakeWorker[];
let client: ExecutionClient;
const flush = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  workers = [];
  client = new ExecutionClient({
    createWorker: () => {
      const worker = new FakeWorker();
      workers.push(worker);
      return worker;
    },
    timeoutMs: 100,
    graceMs: 50,
    initTimeoutMs: 1000,
  });
});
afterEach(() => vi.useRealTimers());

async function start() {
  const promise = client.execute(request);
  const worker = workers.at(-1)!;
  worker.ready();
  await flush();
  return { promise, worker };
}

describe('ExecutionClient', () => {
  it('returns the reply for the matching request id', async () => {
    const { promise, worker } = await start();
    worker.answer(999, 'someone else');
    worker.answer(worker.sent[0].id, 'mine');
    await expect(promise).resolves.toMatchObject({ rows: [['mine']] });
  });

  it('refuses a second concurrent query', async () => {
    const { promise, worker } = await start();
    await expect(client.execute(request)).resolves.toMatchObject({ kind: 'busy' });
    worker.answer(worker.sent[0].id, 'first');
    await expect(promise).resolves.toMatchObject({ status: 'ok' });
  });

  it('kills a worker that never answers, then recovers with a new one', async () => {
    const { promise, worker } = await start();
    await vi.advanceTimersByTimeAsync(149);
    expect(worker.terminated).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(promise).resolves.toMatchObject({ kind: 'timeout' });
    expect(worker.terminated).toBe(true);
    expect(workers).toHaveLength(2);
    const next = await start();
    next.worker.answer(next.worker.sent[0].id, 'recovered');
    await expect(next.promise).resolves.toMatchObject({ rows: [['recovered']] });
  });

  it('cancels, and ignores a late reply from the old worker', async () => {
    const old = await start();
    client.cancel();
    await expect(old.promise).resolves.toMatchObject({ kind: 'cancelled' });
    expect(old.worker.terminated).toBe(true);

    const next = await start();
    // Same id on purpose: only the worker instance can tell them apart.
    old.worker.handler?.({ data: { type: 'result', id: next.worker.sent[0].id, reply: { status: 'ok', columns: [], rows: [['stale']] } } });
    next.worker.answer(next.worker.sent[0].id, 'fresh');
    await expect(next.promise).resolves.toMatchObject({ rows: [['fresh']] });
  });

  it('can cancel while the engine is still loading without sending the query', async () => {
    const promise = client.execute(request);
    const first = workers[0];
    client.cancel();
    await expect(promise).resolves.toMatchObject({ kind: 'cancelled' });
    first.ready();
    await flush();
    expect(first.sent).toHaveLength(0);
  });

  it('does not start the query clock until the engine is ready', async () => {
    const promise = client.execute(request);
    await vi.advanceTimersByTimeAsync(500);
    workers[0].ready();
    await flush();
    workers[0].answer(workers[0].sent[0].id, 'slow load, fast query');
    await expect(promise).resolves.toMatchObject({ status: 'ok' });
  });

  it('reports initialisation errors and tries again next time', async () => {
    const promise = client.execute(request);
    workers[0].emit({ type: 'init_error', message: 'no wasm' });
    await expect(promise).resolves.toMatchObject({ kind: 'internal', message: expect.stringContaining('no wasm') });
    const next = await start();
    expect(workers).toHaveLength(2);
    next.worker.answer(next.worker.sent[0].id, 'ok');
    await expect(next.promise).resolves.toMatchObject({ status: 'ok' });
  });

  it('gives up if the engine never loads', async () => {
    const promise = client.execute(request);
    await vi.advanceTimersByTimeAsync(1000);
    await expect(promise).resolves.toMatchObject({ kind: 'internal' });
  });

  it('survives a worker that cannot be constructed', async () => {
    const broken = new ExecutionClient({ createWorker: () => { throw new Error('blocked'); } });
    await expect(broken.execute(request)).resolves.toMatchObject({ kind: 'internal' });
  });
});

describe('worker message validation', () => {
  it('rejects malformed messages', () => {
    for (const bad of [null, 'x', {}, { type: 'result', id: '1', reply: {} }, { type: 'result', id: 1, reply: { status: 'ok' } }, { type: 'ready' }]) {
      expect(parseFromWorker(bad)).toBeNull();
    }
    expect(parseFromWorker({ type: 'ready', sqliteVersion: '3' })).not.toBeNull();
  });
});
