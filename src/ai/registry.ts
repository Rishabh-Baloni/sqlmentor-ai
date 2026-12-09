import { DEMOS, demoById } from '../content/demos';
import { validateGenerated } from '../content/generate';
import { PATTERNS, THEMES, instantiate, matchPatterns } from '../content/patterns';
import { byId } from '../content/bank';
import type { Exercise } from '../content/types';
import type { Executor } from '../engine/types';
import { pickAny, pickExercise } from '../lib/select';
import type { Suggestion, Workspace } from '../lib/workspace';
import { SERVER_TOOLS, TOOL_SCHEMAS, type ToolName } from './tools';

export interface RegistryHost {
  setWorkspace: (w: Workspace) => void;
  setSuggestions: (s: Suggestion[]) => void;
  execute: Executor;
  seen: Set<string>;
  recent: Set<string>;
  listGenerated: () => Promise<{ json: string; concepts: string[] }[]>;
  saveGenerated: (g: { hash: string; concepts: string[]; difficulty: string; verified: boolean; json: string }) => void;
  /** Failed generations since the last user message (bounded retries). */
  failures: { current: number };
  /** An interview or other modal activity that must not be replaced by a model action. */
  locked: () => boolean;
}

export const MAX_GENERATION_FAILURES = 2;
let counter = 0;
const next = () => ++counter;

/**
 * Every model tool call passes through here. Unknown names and invalid input are rejected and reported back
 * to the model as an error; nothing else can reach the UI. Returns a SMALL JSON result for the model.
 */
export async function runTool(name: string, input: unknown, host: RegistryHost): Promise<{ ok: true; output: unknown } | { ok: false; error: string }> {
  if (!Object.hasOwn(TOOL_SCHEMAS, name)) return { ok: false, error: `Unknown tool ${name}` };
  const tool = name as ToolName;
  if (SERVER_TOOLS.includes(tool)) return { ok: false, error: 'server tool' };
  const parsed = TOOL_SCHEMAS[tool].safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') };
  // The model cannot interrupt a running timed interview.
  if (host.locked() && tool !== 'recommend_next') return { ok: false, error: 'A timed interview is in progress. Do not change the screen.' };

  /** A model-written "why this one" is shown only if it plausibly matches the exercise; otherwise a deterministic line is used. */
  const open = (exercise: Exercise, reason?: string) => {
    const words = (t: string) => new Set(t.toLowerCase().match(/[a-z]{5,}/g) ?? []);
    const ex = words(`${exercise.title} ${exercise.concepts.join(' ')} ${exercise.prompt}`);
    const plausible = reason && [...words(reason)].some((w) => ex.has(w));
    host.setWorkspace({ kind: 'exercise', exercise, reason: plausible ? reason : `Picked for: ${exercise.concepts.slice(0, 3).join(', ')}.`, key: next() });
  };
  switch (tool) {
    case 'open_demo': {
      const a = parsed.data as { demoId: string; variantId?: string };
      const demo = demoById(a.demoId);
      if (!demo) return { ok: false, error: `No demo ${a.demoId}. Available: ${DEMOS.map((d) => d.id).join(', ')}` };
      const variantId = demo.variants.some((v) => v.id === a.variantId) ? a.variantId : undefined;
      host.setWorkspace({ kind: 'demo', demoId: demo.id, variantId, key: next() });
      return { ok: true, output: { opened: demo.title, variants: demo.variants.map((v) => v.id), note: 'Learner can switch variants and edit rows. Ask them to predict, then continue.' } };
    }
    case 'select_exercise': {
      const a = parsed.data as { concepts: string[]; difficulty?: 'easy' | 'medium' | 'hard'; reason: string };
      let e = pickExercise({ concepts: a.concepts, difficulty: a.difficulty, seen: host.seen, recent: host.recent });
      // Bank matches all seen? Reuse an unseen saved generated exercise (re-validated) before anything else.
      if (!e || host.seen.has(e.id)) e = (await reuseGenerated(host, a.concepts)) ?? e ?? pickAny({ difficulty: a.difficulty, seen: host.seen, recent: host.recent });
      if (!e) return { ok: false, error: 'No exercise available' };
      open(e, a.reason);
      return { ok: true, output: { opened: e.title, difficulty: e.difficulty, concepts: e.concepts, verified: e.verified, ...(e.verified ? {} : { experimental: true }) } };
    }
    case 'pattern_exercise': {
      const a = parsed.data as { pattern?: string; topic?: string[]; theme?: string; difficulty?: 'easy' | 'medium' | 'hard'; reason: string };
      const matched = a.pattern ? [] : matchPatterns(a.topic ?? [], a.difficulty, true);
      const pool = a.pattern ? PATTERNS.filter((p) => p.id === a.pattern) : matched.length ? matched : PATTERNS.filter((p) => !a.difficulty || p.difficulty === a.difficulty);
      const chosen = pool[Math.floor(Math.random() * pool.length)];
      const e = chosen ? await instantiate({ pattern: chosen.id, theme: a.theme && THEMES.some((t) => t.id === a.theme) ? a.theme : undefined }, host.execute) : null;
      if (!e) {
        const f = pickExercise({ concepts: a.topic?.length ? a.topic : chosen?.concepts ?? ['select'], difficulty: a.difficulty, seen: host.seen, recent: host.recent }) ?? pickAny({ seen: host.seen, recent: host.recent });
        if (!f) return { ok: false, error: 'No exercise available' };
        open(f, 'A fresh question could not be built, so here is a verified one.');
        return { ok: true, output: { opened: f.title, fallback: 'verified bank exercise', verified: true } };
      }
      open(e, a.reason);
      return { ok: true, output: { opened: e.title, pattern: e.pattern, difficulty: e.difficulty, note: 'Generated from a verified pattern; reference and alternative agree and wrong answers are rejected.' } };
    }
    case 'generate_exercise': {
      const a = parsed.data as { exercise: unknown; reason: string };
      const v = await validateGenerated(a.exercise, host.execute);
      if (v.ok) {
        open(v.exercise, a.reason);
        host.saveGenerated({ hash: v.hash, concepts: v.exercise.concepts, difficulty: v.exercise.difficulty, verified: false, json: JSON.stringify(a.exercise) });
        return { ok: true, output: { opened: v.exercise.title, experimental: true, note: 'Validated by execution but NOT proven correct; the learner sees it labelled experimental.' } };
      }
      host.failures.current += 1;
      if (host.failures.current >= MAX_GENERATION_FAILURES) {
        // Bounded retries exhausted: fall back to a verified exercise.
        const e = pickExercise({ concepts: (a.exercise as { concepts?: string[] })?.concepts ?? [], seen: host.seen, recent: host.recent }) ?? pickAny({ seen: host.seen, recent: host.recent });
        if (e) { open(e, 'A custom question could not be validated, so here is a verified one.'); return { ok: true, output: { opened: e.title, fallback: 'verified bank exercise', verified: true } }; }
      }
      return { ok: false, error: `Rejected: ${v.reasons.join('; ')}. Fix and retry once.` };
    }
    case 'ask_question': {
      const a = parsed.data as { question: string; options: string[]; correctIndex: number; explanation: string; concept: string };
      if (a.correctIndex >= a.options.length) return { ok: false, error: 'correctIndex out of range' };
      host.setWorkspace({ kind: 'quiz', quiz: a, key: next() });
      return { ok: true, output: { shown: true, note: 'Wait for the learner to answer.' } };
    }
    case 'show_steps': {
      const a = parsed.data as { title: string; steps: { text: string; sql?: string }[] };
      host.setWorkspace({ kind: 'steps', title: a.title, steps: a.steps, key: next() });
      return { ok: true, output: { shown: true } };
    }
    case 'propose_interview': {
      const a = parsed.data as { length: 'quick' | 'standard' | 'full'; difficulty: 'easy' | 'medium' | 'hard' | 'mixed'; note?: string };
      host.setWorkspace({ kind: 'interview-confirm', length: a.length, difficulty: a.difficulty, note: a.note, key: next() });
      return { ok: true, output: { proposed: true, note: 'The learner must press Start. Nothing has started.' } };
    }
    case 'recommend_next': {
      host.setSuggestions((parsed.data as { options: Suggestion[] }).options);
      return { ok: true, output: { shown: true } };
    }
    default:
      return { ok: false, error: 'unhandled' };
  }
}

/** Re-validate saved generated exercises before reuse (never trust stored JSON blindly). */
export async function reuseGenerated(host: Pick<RegistryHost, 'listGenerated' | 'execute' | 'seen'>, concepts: string[]) {
  const rows = await host.listGenerated();
  for (const r of rows) {
    if (!r.concepts.some((c) => concepts.includes(c))) continue;
    try {
      const v = await validateGenerated(JSON.parse(r.json), host.execute);
      if (v.ok && !host.seen.has(v.exercise.id)) return v.exercise;
    } catch { /* ignore corrupt rows */ }
  }
  return null;
}
export { byId };
