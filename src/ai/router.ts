import type { AppState } from './prompt';
import type { ToolName } from './tools';
import type { ModelKind } from './provider';
import { AI_LIMITS } from './config';
import { EVENT_PREFIX } from '../lib/events';
import { ASK_FIRST, TEACH } from './intent';

/**
 * Deterministic turn planner: NO model call. Picks the model, the (few) tools worth paying for, and the budgets.
 * Deterministic app work (running SQL, grading, scoring, timers) never reaches this at all.
 */
export interface Plan { askFirst?: boolean; kind: ModelKind; tools: ToolName[]; effort: 'low' | 'medium'; maxOutputTokens: number; reason: string; returning?: boolean }

export const CORE_TOOLS: ToolName[] = ['open_demo', 'select_exercise', 'ask_question', 'show_steps', 'recommend_next'];

const GENERATE = /\b(generate|create|make|give|write|new|fresh|another|different|unseen|custom)\b[^.?!]{0,40}\b(question|exercise|problem|challenge|scenario)s?\b/i;
const CUSTOM = /\b(custom|my own|specific|experimental|scenario|about (?:my|a|an|the) \w+ (?:business|company|app|shop|store|game|team))\b/i;
const PRACTICE = /\b(challenge me|exercise|practi[sc]e|drill|test me|quiz me|harder|easier|too easy|too hard|next challenge)\b/i;
// Intent is read from the whole request, not from one keyword: "teach me something for interviews" is teaching, not a mock interview.
const MOCK = /\b(mock|interview me|simulat\w+ (?:an? )?interview)\b|\b(?:start|run|do|take|want|give me|begin|set up|practi[sc]e)\b[^.?!]{0,25}\binterview\b/i;
const RETURNING = /\b(continue|resume|pick up|where (was|were|did) i|what(?:'s| is) next|last time|carry on|what should i (?:practi[sc]e|revise|work on|focus on|do)|my (?:weak|weakest)|weak (?:spots?|concepts?|areas?)|revise|my mistakes)\b/i;
const PROFILE = /\b(beginner|new to|experience|years?|i know|i understand|struggle|goal|prepar|job|career|student|advanced|intermediate)\b/i;

export function planTurn(a: { app: Pick<AppState, 'screen'>; lastUserText: string; hasProfile: boolean }): Plan {
  const text = a.lastUserText;
  const base = { kind: 'fast' as ModelKind, effort: 'low' as const, maxOutputTokens: AI_LIMITS.maxOutputTokens };

  if (text.startsWith(EVENT_PREFIX)) {
    const e = text.slice(EVENT_PREFIX.length);
    if (/^Submitted an answer: correct/.test(e)) return { ...base, tools: ['recommend_next'], reason: 'solved' };
    // Diagnosing a wrong submission means comparing the learner's query with the evidence: worth the stronger model (live A/B: 20b misdiagnosed, 120b did not).
    if (/^Submitted an answer: (?!correct)/.test(e)) return { kind: 'strong', tools: [], effort: 'low', maxOutputTokens: AI_LIMITS.maxOutputTokens, reason: 'diagnose' };
    // Hints/help events want a plain-text explanation of the checker's output; no tools means no tool tokens.
    if (/^(Submitted an answer|Asked for|Asked to be walked|Asked what the SQL error)/.test(e)) return { ...base, tools: [], reason: 'feedback' };
    // The review must stay inside the app-computed facts; the stronger model follows that constraint far better (falls back to fast when cooling down).
    if (/^Interview finished/.test(e)) return { kind: 'strong', tools: ['recommend_next'], effort: 'low', maxOutputTokens: AI_LIMITS.maxOutputTokens, reason: 'interview-report' };
    return { ...base, tools: ['open_demo', 'ask_question', 'select_exercise', 'show_steps'], reason: 'learning-event' };
  }
  // Fresh questions come from verified patterns (tiny tool call, fast model). Free-form generation is only for a specific custom scenario.
  if (GENERATE.test(text)) {
    if (CUSTOM.test(text)) return { kind: 'strong', tools: ['generate_exercise', 'select_exercise'], effort: 'medium', maxOutputTokens: AI_LIMITS.generationOutputTokens, reason: 'generation' };
    return { ...base, tools: ['pattern_exercise'], reason: 'pattern' };
  }
  // The learner asked to be asked something first: do that in plain conversation, open nothing yet.
  if (ASK_FIRST.test(text) && !MOCK.test(text)) return { ...base, tools: [], askFirst: true, reason: 'ask-first' };
  if (MOCK.test(text)) return { ...base, tools: ['propose_interview', 'select_exercise', 'recommend_next'], reason: 'interview' };
  // An explicit practice request wants a practice problem, not a lecture: expose only the exercise tool.
  if (PRACTICE.test(text) || (RETURNING.test(text) && !TEACH.test(text))) return { ...base, tools: ['select_exercise'], reason: RETURNING.test(text) ? 'returning' : 'practice', returning: RETURNING.test(text) };
  const tools: ToolName[] = [...CORE_TOOLS];
  const returning = RETURNING.test(text) && !TEACH.test(text);
  if (!a.hasProfile && PROFILE.test(text)) tools.push('remember_profile');
  return { ...base, tools, reason: returning ? 'returning' : 'teach', returning };
}
