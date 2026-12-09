import { authTables } from '@convex-dev/auth/server';
import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';

/** Minimal schema. Every row is owned by `userId`, which always comes from ctx.auth, never from the client. */
export default defineSchema({
  ...authTables,
  profiles: defineTable({
    userId: v.id('users'),
    level: v.optional(v.string()),
    goals: v.optional(v.string()),
    notes: v.optional(v.string()),
    updatedAt: v.number(),
  }).index('by_user', ['userId']),
  attempts: defineTable({
    userId: v.id('users'),
    exerciseId: v.string(),
    source: v.union(v.literal('bank'), v.literal('generated')),
    verified: v.boolean(),
    mode: v.union(v.literal('practice'), v.literal('interview')),
    concepts: v.array(v.string()),
    verdict: v.string(),
    solved: v.boolean(),
    assisted: v.boolean(),
    ts: v.number(),
  }).index('by_user_ts', ['userId', 'ts']),
  sessions: defineTable({
    userId: v.id('users'),
    startedAt: v.number(),
    endedAt: v.number(),
    title: v.string(),
    summary: v.string(),
    concepts: v.array(v.string()),
  }).index('by_user_ended', ['userId', 'endedAt']),
  interviews: defineTable({
    userId: v.id('users'),
    ts: v.number(),
    length: v.string(),
    difficulty: v.string(),
    score: v.number(),
    total: v.number(),
    questionIds: v.array(v.string()),
    weak: v.array(v.string()),
    strong: v.array(v.string()),
  }).index('by_user_ts', ['userId', 'ts']),
  generated: defineTable({
    userId: v.id('users'),
    hash: v.string(),
    concepts: v.array(v.string()),
    difficulty: v.string(),
    verified: v.boolean(),
    json: v.string(),
    createdAt: v.number(),
  }).index('by_user_created', ['userId', 'createdAt']).index('by_user_hash', ['userId', 'hash']),
  usage: defineTable({
    key: v.string(), // `${userId}:${day}`, `${userId}:${day}:p` (personal key) or `global:${day}`
    count: v.number(),
    /** Model tokens spent (input+output), recorded after each reply. */
    tokens: v.optional(v.number()),
    lastAt: v.number(),
  }).index('by_key', ['key']),
});
