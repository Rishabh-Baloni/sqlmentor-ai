import { getAuthUserId } from '@convex-dev/auth/server';
import { paginationOptsValidator } from 'convex/server';
import { v } from 'convex/values';
import { mutation, query } from './builders';
import { LIMITS } from './limits';

const short = (s: string, n: number) => s.slice(0, n);
const verdictV = v.string();

async function requireUser(ctx: { auth: Parameters<typeof getAuthUserId>[0]['auth'] }) {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new Error('Not signed in');
  return userId;
}

export const recordAttempt = mutation({
  args: {
    exerciseId: v.string(), source: v.union(v.literal('bank'), v.literal('generated')), verified: v.boolean(),
    mode: v.union(v.literal('practice'), v.literal('interview')),
    concepts: v.array(v.string()), verdict: verdictV, solved: v.boolean(), assisted: v.boolean(),
  },
  handler: async (ctx, a) => {
    const userId = await requireUser(ctx);
    await ctx.db.insert('attempts', {
      userId, exerciseId: short(a.exerciseId, 80), source: a.source, verified: a.verified, mode: a.mode,
      concepts: a.concepts.slice(0, 8).map((c) => short(c, 40)), verdict: short(a.verdict, 30),
      solved: a.solved, assisted: a.assisted, ts: Date.now(),
    });
    const old = await ctx.db.query('attempts').withIndex('by_user_ts', (q) => q.eq('userId', userId)).order('asc').take(LIMITS.maxAttempts + 20);
    if (old.length > LIMITS.maxAttempts) for (const d of old.slice(0, old.length - LIMITS.maxAttempts)) await ctx.db.delete(d._id);
  },
});

export const saveSession = mutation({
  args: { startedAt: v.number(), title: v.string(), summary: v.string(), concepts: v.array(v.string()) },
  handler: async (ctx, a) => {
    const userId = await requireUser(ctx);
    const row = {
      userId, startedAt: a.startedAt, endedAt: Date.now(), title: short(a.title, 80),
      summary: short(a.summary, 600), concepts: a.concepts.slice(0, 8).map((c) => short(c, 40)),
    };
    // One row per session: saving again updates it instead of duplicating.
    const recent = await ctx.db.query('sessions').withIndex('by_user_ended', (q) => q.eq('userId', userId)).order('desc').take(5);
    const existing = recent.find((r) => r.startedAt === a.startedAt);
    if (existing) await ctx.db.patch(existing._id, row);
    else await ctx.db.insert('sessions', row);
    const all = await ctx.db.query('sessions').withIndex('by_user_ended', (q) => q.eq('userId', userId)).order('asc').take(LIMITS.maxSessions + 10);
    if (all.length > LIMITS.maxSessions) for (const d of all.slice(0, all.length - LIMITS.maxSessions)) await ctx.db.delete(d._id);
  },
});

export const recordInterview = mutation({
  args: {
    length: v.string(), difficulty: v.string(), score: v.number(), total: v.number(),
    questionIds: v.array(v.string()), weak: v.array(v.string()), strong: v.array(v.string()),
  },
  handler: async (ctx, a) => {
    const userId = await requireUser(ctx);
    await ctx.db.insert('interviews', {
      userId, ts: Date.now(), length: short(a.length, 12), difficulty: short(a.difficulty, 12),
      score: a.score, total: a.total, questionIds: a.questionIds.slice(0, 30),
      weak: a.weak.slice(0, 8), strong: a.strong.slice(0, 8),
    });
    const all = await ctx.db.query('interviews').withIndex('by_user_ts', (q) => q.eq('userId', userId)).order('asc').take(LIMITS.maxInterviews + 10);
    if (all.length > LIMITS.maxInterviews) for (const d of all.slice(0, all.length - LIMITS.maxInterviews)) await ctx.db.delete(d._id);
  },
});

export const setProfile = mutation({
  args: { level: v.optional(v.string()), goals: v.optional(v.string()), notes: v.optional(v.string()) },
  handler: async (ctx, a) => {
    const userId = await requireUser(ctx);
    const row = await ctx.db.query('profiles').withIndex('by_user', (q) => q.eq('userId', userId)).unique();
    const next = {
      level: a.level === undefined ? row?.level : short(a.level, 40),
      goals: a.goals === undefined ? row?.goals : short(a.goals, 200),
      notes: a.notes === undefined ? row?.notes : short(a.notes, 300),
      updatedAt: Date.now(),
    };
    if (row) await ctx.db.patch(row._id, next);
    else await ctx.db.insert('profiles', { userId, ...next });
  },
});

/** Compact, evidence-only student context. Everything here is derived from stored rows. */
export const context = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;
    const profile = await ctx.db.query('profiles').withIndex('by_user', (q) => q.eq('userId', userId)).unique();
    const attempts = await ctx.db.query('attempts').withIndex('by_user_ts', (q) => q.eq('userId', userId)).order('desc').take(120);
    const lastSession = await ctx.db.query('sessions').withIndex('by_user_ended', (q) => q.eq('userId', userId)).order('desc').first();
    const lastInterview = await ctx.db.query('interviews').withIndex('by_user_ts', (q) => q.eq('userId', userId)).order('desc').first();

    // Only verified, practice-mode attempts count as learning evidence.
    const stat = new Map<string, { wrong: number; solved: number; assisted: number }>();
    for (const at of attempts) {
      if (!at.verified || at.verdict === 'skipped') continue; // a skip is not a wrong answer
      for (const c of at.concepts) {
        const s = stat.get(c) ?? { wrong: 0, solved: 0, assisted: 0 };
        if (at.solved) { if (at.assisted) s.assisted++; else s.solved++; } else s.wrong++;
        stat.set(c, s);
      }
    }
    const rows = [...stat.entries()].map(([concept, s]) => ({ concept, ...s }));
    const struggling = rows.filter((r) => r.wrong >= 2 && r.wrong > r.solved).sort((a, b) => b.wrong - a.wrong).slice(0, 5);
    const comfortable = rows.filter((r) => r.solved >= 2 && r.wrong <= r.solved).sort((a, b) => b.solved - a.solved).slice(0, 5);
    return {
      profile: profile ? { level: profile.level, goals: profile.goals, notes: profile.notes } : null,
      attemptCount: attempts.length,
      struggling, comfortable,
      lastSession: lastSession ? { title: lastSession.title, summary: lastSession.summary, concepts: lastSession.concepts, endedAt: lastSession.endedAt } : null,
      lastInterview: lastInterview ? { score: lastInterview.score, total: lastInterview.total, weak: lastInterview.weak, ts: lastInterview.ts } : null,
    };
  },
});

/** Exercise ids the user has already attempted, for "unseen first" selection. */
export const seenIds = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return { seen: [] as string[], recent: [] as string[], solved: [] as string[], failed: [] as string[] };
    const rows = await ctx.db.query('attempts').withIndex('by_user_ts', (q) => q.eq('userId', userId)).order('desc').take(LIMITS.maxAttempts);
    const recent = rows.slice(0, 40).map((r) => r.exerciseId);
    // solved = solved without help at least once; failed = attempted but never solved (weak spots worth revisiting).
    const solved = new Set(rows.filter((r) => r.solved && !r.assisted).map((r) => r.exerciseId));
    const anySolved = new Set(rows.filter((r) => r.solved).map((r) => r.exerciseId));
    const failed = new Set(rows.filter((r) => r.verdict !== 'skipped' && !anySolved.has(r.exerciseId)).map((r) => r.exerciseId));
    return { seen: [...new Set(rows.map((r) => r.exerciseId))], recent: [...new Set(recent)], solved: [...solved], failed: [...failed] };
  },
});

export const sessions = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, { paginationOpts }) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return { page: [], isDone: true, continueCursor: '' };
    return await ctx.db.query('sessions').withIndex('by_user_ended', (q) => q.eq('userId', userId)).order('desc').paginate(paginationOpts);
  },
});

/** Deletes the caller's learning data in bounded batches. Call repeatedly until `done`. */
export const deleteMine = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await requireUser(ctx);
    let budget = 300;
    const sweep = async (table: 'attempts' | 'sessions' | 'interviews' | 'generated' | 'profiles') => {
      if (budget <= 0) return;
      const rows = await ctx.db.query(table).filter((q) => q.eq(q.field('userId'), userId)).take(budget);
      for (const r of rows) await ctx.db.delete(r._id);
      budget -= rows.length;
    };
    for (const t of ['attempts', 'sessions', 'interviews', 'generated', 'profiles'] as const) await sweep(t);
    return { done: budget > 0 };
  },
});
