import { DEFAULT_LIMITS } from './limits';
import { parseFromWorker, type ToWorker } from './protocol';
import type { ErrorKind, ExecReply, ExecRequest } from './types';

export interface WorkerLike {
  postMessage(message: ToWorker): void;
  terminate(): void;
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: ((event: unknown) => void) | null;
}

export interface ClientOptions {
  createWorker: () => WorkerLike;
  timeoutMs?: number;
  /** Extra time for SQLite to interrupt itself before the worker is killed. */
  graceMs?: number;
  initTimeoutMs?: number;
}

interface Instance {
  worker: WorkerLike;
  ready: Promise<string>;
  fail: (reason: string) => void;
}

interface Pending {
  id: number;
  finish: (reply: ExecReply) => void;
}

const failureReply = (kind: ErrorKind, message: string): ExecReply => ({ status: 'error', kind, message, elapsedMs: 0 });

/**
 * Owns the worker from the main thread: one query at a time, a watchdog the
 * worker cannot block, and termination plus replacement on timeout or cancel.
 */
export class ExecutionClient {
  private instance: Instance | null = null;
  private pending: Pending | null = null;
  private nextId = 1;
  private readonly timeoutMs: number;
  private readonly graceMs: number;
  private readonly initTimeoutMs: number;

  constructor(private readonly options: ClientOptions) {
    this.timeoutMs = options.timeoutMs ?? DEFAULT_LIMITS.timeoutMs;
    this.graceMs = options.graceMs ?? 750;
    this.initTimeoutMs = options.initTimeoutMs ?? 20_000;
  }

  /** Resolves with the SQLite version once a worker is usable. */
  ready(): Promise<string> {
    return this.current().ready;
  }

  execute = (request: ExecRequest): Promise<ExecReply> => {
    if (this.pending) return Promise.resolve(failureReply('busy', 'Another query is still running.'));
    const id = this.nextId++;

    return new Promise<ExecReply>((resolve) => {
      let watchdog: ReturnType<typeof setTimeout> | undefined;
      const pending: Pending = {
        id,
        finish: (reply) => {
          if (this.pending !== pending) return;
          this.pending = null;
          clearTimeout(watchdog);
          resolve(reply);
        },
      };
      this.pending = pending;

      const instance = this.current();
      instance.ready.then(
        () => {
          if (this.pending !== pending) return; // cancelled while loading
          // The clock starts after initialisation, so a slow first load is not a slow query.
          watchdog = setTimeout(() => {
            this.discard('The query exceeded the time limit.');
            pending.finish(failureReply('timeout', `Stopped after the ${this.timeoutMs} ms time limit.`));
            this.current();
          }, this.timeoutMs + this.graceMs);
          instance.worker.postMessage({ type: 'execute', id, ...request });
        },
        (error: Error) => pending.finish(failureReply('internal', error.message)),
      );
    });
  };

  cancel(): void {
    const pending = this.pending;
    if (!pending) return;
    this.discard('Cancelled.');
    pending.finish(failureReply('cancelled', 'Execution was cancelled.'));
    this.current(); // warm up the replacement
  }

  dispose(): void {
    const pending = this.pending;
    this.discard('Closed.');
    pending?.finish(failureReply('cancelled', 'Execution was cancelled.'));
  }

  private discard(reason: string): void {
    const instance = this.instance;
    if (!instance) return;
    this.instance = null;
    instance.worker.onmessage = null;
    instance.worker.onerror = null;
    instance.worker.terminate();
    instance.fail(reason);
  }

  private current(): Instance {
    if (this.instance) return this.instance;

    let worker: WorkerLike;
    try {
      worker = this.options.createWorker();
    } catch (error) {
      const failed = Promise.reject<string>(new Error(`Could not start the SQL engine: ${String(error)}`));
      failed.catch(() => {});
      return { worker: { postMessage() {}, terminate() {}, onmessage: null, onerror: null }, ready: failed, fail() {} };
    }

    let resolveReady!: (version: string) => void;
    let rejectReady!: (error: Error) => void;
    const ready = new Promise<string>((resolve, reject) => {
      resolveReady = resolve;
      rejectReady = reject;
    });
    ready.catch(() => {});

    const instance: Instance = { worker, ready, fail: (reason) => rejectReady(new Error(reason)) };
    this.instance = instance;

    const broken = (message: string) => {
      if (this.instance !== instance) return;
      clearTimeout(initTimer);
      this.discard(message);
      this.pending?.finish(failureReply('internal', message));
    };
    const initTimer = setTimeout(() => broken('The SQL engine took too long to load.'), this.initTimeoutMs);

    worker.onmessage = (event) => {
      // Messages from a replaced worker are ignored.
      if (this.instance !== instance) return;
      const message = parseFromWorker(event.data);
      if (!message) return;
      if (message.type === 'ready') {
        clearTimeout(initTimer);
        resolveReady(message.sqliteVersion);
      } else if (message.type === 'init_error') {
        broken(`Could not start the SQL engine: ${message.message}`);
      } else if (this.pending?.id === message.id) {
        this.pending.finish(message.reply);
      }
    };
    worker.onerror = () => broken('The SQL engine stopped unexpectedly.');
    ready.finally(() => clearTimeout(initTimer)).catch(() => {});
    return instance;
  }
}
