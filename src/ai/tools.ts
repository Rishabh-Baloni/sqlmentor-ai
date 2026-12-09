import { z } from 'zod';
import { GeneratedSpec } from '../content/generate';
import { DEMOS } from '../content/demos';
import { PATTERNS, THEMES } from '../content/patterns';

/**
 * THE ALLOWLIST. Only tools declared here can run. Each input is Zod-validated on the server (by the AI SDK)
 * and again on the client before anything touches the UI. Tools return data; they never execute model code.
 * Running or grading SQL is NOT a tool: it is a deterministic app event.
 */
const demoIds = DEMOS.map((d) => d.id) as [string, ...string[]];
const patternIds = PATTERNS.map((p) => p.id) as [string, ...string[]];
const themeIds = THEMES.map((t) => t.id) as [string, ...string[]];

export const TOOL_SCHEMAS = {
  open_demo: z.object({
    demoId: z.enum(demoIds).describe('Which interactive demonstration to open.'),
    variantId: z.string().max(30).optional().describe('Optional variant id to show first.'),
  }),
  select_exercise: z.object({
    concepts: z.array(z.string().max(40)).min(1).max(4).describe('Concept ids or plain topic words, e.g. "outer", "left join", "window".'),
    difficulty: z.enum(['easy', 'medium', 'hard']).optional(),
    reason: z.string().max(200).describe('One sentence shown to the learner on why this challenge.'),
  }),
  pattern_exercise: z.object({
    pattern: z.enum(patternIds).optional().describe('Reusable question pattern. Omit to let the app match the topic.'),
    topic: z.array(z.string().max(40)).max(4).optional().describe('Topic words used when no pattern is given.'),
    theme: z.enum(themeIds).optional().describe('Scenario flavour that fits the learner.'),
    difficulty: z.enum(['easy', 'medium', 'hard']).optional(),
    reason: z.string().max(200),
  }),
  generate_exercise: z.object({ exercise: GeneratedSpec, reason: z.string().max(200) }),
  ask_question: z.object({
    question: z.string().min(5).max(300),
    options: z.array(z.string().min(1).max(160)).min(2).max(4),
    correctIndex: z.number().int().min(0).max(3),
    explanation: z.string().max(400).describe('Shown only after the learner answers.'),
    concept: z.string().max(40),
  }),
  show_steps: z.object({
    title: z.string().max(80),
    steps: z.array(z.object({ text: z.string().max(240), sql: z.string().max(400).optional() })).min(2).max(6),
  }),
  propose_interview: z.object({
    length: z.enum(['quick', 'standard', 'full']),
    difficulty: z.enum(['easy', 'medium', 'hard', 'mixed']),
    note: z.string().max(200).optional(),
  }),
  recommend_next: z.object({
    options: z.array(z.object({ label: z.string().max(40), prompt: z.string().max(200) })).min(1).max(3),
  }),
  remember_profile: z.object({
    level: z.enum(['beginner', 'some-experience', 'intermediate', 'advanced']).optional(),
    goals: z.string().max(200).optional(),
    note: z.string().max(300).optional(),
  }),
} as const;

export type ToolName = keyof typeof TOOL_SCHEMAS;
export const TOOL_NAMES = Object.keys(TOOL_SCHEMAS) as ToolName[];

/** Server-executed tools (they need the verified user token). Everything else is handled in the browser. */
export const SERVER_TOOLS: ToolName[] = ['remember_profile'];

export const TOOL_DESCRIPTIONS: Record<ToolName, string> = {
  open_demo: 'Open an interactive demonstration (tables, variants, live result) in the workspace. Use when teaching a concept.',
  select_exercise: 'Open a practice challenge from the verified exercise bank, preferring unseen ones. Use after teaching or when the learner asks to practise.',
  pattern_exercise: `Make a NEW exercise from a verified reusable pattern (preferred for fresh/new questions; cheap and checked by the app). Patterns: ${PATTERNS.map((p) => p.id).join(', ')}. Pick a theme that suits the learner.`,
  generate_exercise: 'Free-form custom exercise, ONLY when the learner wants a specific scenario no pattern fits. Invent a fresh real-world scenario (not a renamed textbook one): 2-3 small tables, 3-8 sample rows each written as ONE compact string per table (rows split by semicolons, cells by commas, ~ for NULL, no commas inside text, e.g. 1,Ann,5;2,Bo,~), expectedSample the same way, one reference SELECT with every output column aliased in snake_case, and expectedSample rows. The app builds hidden edge-case datasets (NULLs, repeats, no-match rows) itself and rejects the exercise if the reference fails or disagrees with expectedSample.',
  ask_question: 'Show a short multiple-choice or prediction question in the workspace to check understanding.',
  show_steps: 'Show a short step-by-step explanation of how a query works.',
  propose_interview: 'PROPOSE a timed mock interview. The learner must confirm before it starts. Never start one yourself.',
  recommend_next: 'Offer 1-3 clickable next activities based on evidence from the learning context.',
  remember_profile: 'Save a durable fact the learner told you (experience level, goal, preference). Only use what they actually said.',
};
