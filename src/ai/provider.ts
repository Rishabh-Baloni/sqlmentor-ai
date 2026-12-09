import { createGroq } from '@ai-sdk/groq';
import { DEFAULT_FAST_MODEL, DEFAULT_STRONG_MODEL } from './config';

/** The only place a provider and model are chosen. Swap the provider here; nothing else knows about Groq. */
export type ModelKind = 'fast' | 'strong';

export const modelId = (kind: ModelKind) =>
  kind === 'fast' ? process.env.GROQ_FAST_MODEL || DEFAULT_FAST_MODEL : process.env.GROQ_MODEL || DEFAULT_STRONG_MODEL;

/** `apiKey` is a learner's own key (never logged, never stored); otherwise the server's shared key is used. */
export function getModel(kind: ModelKind, apiKey?: string) {
  const key = apiKey || process.env.GROQ_API_KEY;
  if (!key) return null;
  return createGroq({ apiKey: key })(modelId(kind));
}

export const providerConfigured = () => Boolean(process.env.GROQ_API_KEY);

/**
 * Lightweight, in-memory memory of "this shared model said it is out of quota until X". It stops us from
 * hammering an exhausted quota; it is a best-effort optimisation, not the source of truth (Convex limits are).
 */
const cooldown = new Map<string, number>();
export function parseRetryMs(text: string): number {
  const m = /try again in\s+(?:(\d+)h)?\s*(?:(\d+)m)?\s*(?:([\d.]+)s)?/i.exec(text);
  if (!m) return 60_000;
  const ms = ((+(m[1] ?? 0)) * 3600 + (+(m[2] ?? 0)) * 60 + (+(m[3] ?? 0))) * 1000;
  return Math.min(Math.max(ms, 15_000), 3_600_000);
}
export const noteRateLimit = (id: string, text: string, now = Date.now()) => void cooldown.set(id, now + parseRetryMs(text));
export const coolingDown = (id: string, now = Date.now()) => (cooldown.get(id) ?? 0) > now;
export const _resetCooldowns = () => cooldown.clear();
