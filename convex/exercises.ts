import { getAuthUserId } from '@convex-dev/auth/server';
import { v } from 'convex/values';
import { mutation, query } from './builders';
import { LIMITS } from './limits';

/** Validated generated exercises, saved per user so they can be reused. The client re-validates before use. */
export const saveGenerated = mutation({
  args: { hash: v.string(), concepts: v.array(v.string()), difficulty: v.string(), verified: v.boolean(), json: v.string() },
  handler: async (ctx, a) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error('Not signed in');
    if (a.json.length > 60_000) throw new Error('Exercise too large');
    const dupe = await ctx.db.query('generated').withIndex('by_user_hash', (q) => q.eq('userId', userId).eq('hash', a.hash)).first();
    if (dupe) return;
    await ctx.db.insert('generated', { userId, hash: a.hash.slice(0, 64), concepts: a.concepts.slice(0, 8), difficulty: a.difficulty.slice(0, 10), verified: a.verified, json: a.json, createdAt: Date.now() });
    const all = await ctx.db.query('generated').withIndex('by_user_created', (q) => q.eq('userId', userId)).order('asc').take(LIMITS.maxGenerated + 10);
    if (all.length > LIMITS.maxGenerated) for (const d of all.slice(0, all.length - LIMITS.maxGenerated)) await ctx.db.delete(d._id);
  },
});

export const listGenerated = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];
    const rows = await ctx.db.query('generated').withIndex('by_user_created', (q) => q.eq('userId', userId)).order('desc').take(LIMITS.maxGenerated);
    return rows.map((r) => ({ hash: r.hash, concepts: r.concepts, difficulty: r.difficulty, json: r.json }));
  },
});
