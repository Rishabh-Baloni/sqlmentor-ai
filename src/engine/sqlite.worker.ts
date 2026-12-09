import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { DEFAULT_LIMITS } from './limits';
import type { FromWorker, ToWorker } from './protocol';
import { SessionHost } from './session';

const post = (message: FromWorker) => self.postMessage(message);

const host = sqlite3InitModule().then((sqlite3) => {
  post({ type: 'ready', sqliteVersion: sqlite3.capi.sqlite3_libversion() });
  return new SessionHost(sqlite3, DEFAULT_LIMITS);
});

host.catch((error: unknown) => {
  post({ type: 'init_error', message: error instanceof Error ? error.message : String(error) });
});

self.onmessage = async (event: MessageEvent<ToWorker>) => {
  const { type, id, ...request } = event.data;
  if (type !== 'execute') return;
  try {
    post({ type: 'result', id, reply: (await host).execute(request) });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    post({ type: 'result', id, reply: { status: 'error', kind: 'internal', message, elapsedMs: 0 } });
  }
};
