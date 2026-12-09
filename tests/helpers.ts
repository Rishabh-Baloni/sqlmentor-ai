import sqlite3InitModule, { type Sqlite3Static } from '@sqlite.org/sqlite-wasm';
import { DEFAULT_LIMITS, type Limits } from '../src/engine/limits';
import { SessionHost } from '../src/engine/session';
import type { Executor } from '../src/engine/types';

let loading: Promise<Sqlite3Static> | undefined;
export const loadSqlite = () => (loading ??= sqlite3InitModule());

/** The real WASM engine without a worker. */
export async function directExecutor(limits: Partial<Limits> = {}): Promise<Executor> {
  const host = new SessionHost(await loadSqlite(), { ...DEFAULT_LIMITS, ...limits });
  return async (request) => host.execute(request);
}
