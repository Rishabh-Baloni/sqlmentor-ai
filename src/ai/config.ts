/** Bounds for free-tier safety. Change here, not in call sites. */
export const AI_LIMITS = {
  /** Tool-call/response rounds the model may take for ONE user message (server side, per request). */
  maxStepsPerRequest: 3,
  /** Automatic client re-sends after client-side tool results, per user message. */
  maxAutoContinuations: 2,
  /** Output budget (reasoning + text + tool arguments) for routine turns vs. question generation. */
  maxOutputTokens: 700,
  generationOutputTokens: 1800,
  requestTimeoutMs: 45_000,
  /** Messages (not characters) sent as history. Older context is the stored compact summary. */
  historyMessages: 8,
  maxBodyBytes: 120_000,
} as const;

/**
 * Provider/model are configuration, not code. `fast` serves routine turns, `strong` serves question generation.
 * Env: GROQ_FAST_MODEL, GROQ_MODEL. Read at call time so tests and deployments can change them.
 */
export const DEFAULT_FAST_MODEL = 'openai/gpt-oss-20b';
export const DEFAULT_STRONG_MODEL = 'openai/gpt-oss-120b';
