import type { ExecReply, ExecRequest } from './types';

export type ToWorker = ExecRequest & { type: 'execute'; id: number };

export type FromWorker =
  | { type: 'ready'; sqliteVersion: string }
  | { type: 'init_error'; message: string }
  | { type: 'result'; id: number; reply: ExecReply };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/** Returns null for anything that is not a well-formed worker message. */
export function parseFromWorker(data: unknown): FromWorker | null {
  if (!isRecord(data)) return null;
  if (data.type === 'ready' && typeof data.sqliteVersion === 'string') return data as FromWorker;
  if (data.type === 'init_error' && typeof data.message === 'string') return data as FromWorker;
  if (data.type !== 'result' || typeof data.id !== 'number' || !isRecord(data.reply)) return null;
  const reply = data.reply;
  if (reply.status === 'ok' && Array.isArray(reply.columns) && Array.isArray(reply.rows)) return data as FromWorker;
  if (reply.status === 'error' && typeof reply.kind === 'string' && typeof reply.message === 'string') {
    return data as FromWorker;
  }
  return null;
}
