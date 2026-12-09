/** Free-tier protection. Groq's free plan is shared by every visitor of a deployment. All numbers are configurable here. */
export const LIMITS = {
  /** Shared-key requests per user per UTC day. */
  anonymousPerDay: 40,
  signedInPerDay: 60,
  /** Shared-key model tokens per user per UTC day (the real budget: Groq limits are token based). */
  anonymousTokensPerDay: 30_000,
  signedInTokensPerDay: 60_000,
  /** Whole deployment, shared key, per UTC day. Stay under the Groq per-model daily token limit seen in the console. */
  globalPerDay: 250,
  globalTokensPerDay: 180_000,
  /** Infrastructure/abuse guard for people using their OWN Groq key (their quota, our server time). */
  personalPerDay: 500,
  minIntervalMs: 250,
  /** Retention caps. */
  maxAttempts: 500,
  maxSessions: 60,
  maxInterviews: 40,
  maxGenerated: 60,
} as const;
