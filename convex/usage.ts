import { getAuthUserId } from '@convex-dev/auth/server';
import { v } from 'convex/values';
import { mutation } from './builders';
import { LIMITS } from './limits';

const day = () => new Date().toISOString().slice(0, 10);

/**
 * Called by the server route BEFORE every model request. Identity is read from the verified token.
 * Returns a refusal reason instead of throwing so the app can show a clear message.
 * `personal`: the request will use the learner's own Groq key, so it never touches the shared global budget
 * (only a per-user infrastructure cap applies).
 */
export const consume = mutation({
  args: { personal: v.optional(v.boolean()) },
  handler: async (ctx, { personal }) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return { ok: false as const, reason: 'unauthenticated' as const };
    const user = await ctx.db.get(userId);
    const anon = (user as { isAnonymous?: boolean } | null)?.isAnonymous === true;
    const now = Date.now();
    const d = day();
    const find = (key: string) => ctx.db.query('usage').withIndex('by_key', (q) => q.eq('key', key)).unique();

    if (personal) {
      const mine = await find(`${userId}:${d}:p`);
      if (mine && now - mine.lastAt < LIMITS.minIntervalMs) return { ok: false as const, reason: 'too_fast' as const };
      if (mine && mine.count >= LIMITS.personalPerDay) return { ok: false as const, reason: 'personal_cap' as const };
      if (mine) await ctx.db.patch(mine._id, { count: mine.count + 1, lastAt: now });
      else await ctx.db.insert('usage', { key: `${userId}:${d}:p`, count: 1, lastAt: now });
      return { ok: true as const, remaining: LIMITS.personalPerDay - (mine ? mine.count + 1 : 1) };
    }

    const limit = anon ? LIMITS.anonymousPerDay : LIMITS.signedInPerDay;
    const tokenLimit = anon ? LIMITS.anonymousTokensPerDay : LIMITS.signedInTokensPerDay;
    const mine = await find(`${userId}:${d}`);
    const all = await find(`global:${d}`);

    if (mine && now - mine.lastAt < LIMITS.minIntervalMs) return { ok: false as const, reason: 'too_fast' as const };
    if (all && (all.count >= LIMITS.globalPerDay || (all.tokens ?? 0) >= LIMITS.globalTokensPerDay)) return { ok: false as const, reason: 'global_quota' as const };
    if (mine && (mine.count >= limit || (mine.tokens ?? 0) >= tokenLimit)) return { ok: false as const, reason: 'user_quota' as const };

    if (mine) await ctx.db.patch(mine._id, { count: mine.count + 1, lastAt: now });
    else await ctx.db.insert('usage', { key: `${userId}:${d}`, count: 1, lastAt: now });
    if (all) await ctx.db.patch(all._id, { count: all.count + 1, lastAt: now });
    else await ctx.db.insert('usage', { key: `global:${d}`, count: 1, lastAt: now });
    return { ok: true as const, remaining: limit - (mine ? mine.count + 1 : 1) };
  },
});

/** Records tokens actually spent by a finished reply (shared-key replies only count toward shared budgets). */
export const addTokens = mutation({
  args: { tokens: v.number() },
  handler: async (ctx, { tokens }) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return;
    const n = Math.max(0, Math.min(20_000, Math.round(tokens)));
    const d = day();
    for (const key of [`${userId}:${d}`, `global:${d}`]) {
      const row = await ctx.db.query('usage').withIndex('by_key', (q) => q.eq('key', key)).unique();
      if (row) await ctx.db.patch(row._id, { tokens: (row.tokens ?? 0) + n });
    }
  },
});
