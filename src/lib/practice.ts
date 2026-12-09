import { BANK, conceptName } from '../content/bank';
import type { Difficulty, Exercise } from '../content/types';
import type { Executor } from '../engine/types';
import { ASK_FIRST, TEACH } from '../ai/intent';
import { interviewPool } from './interview';
import { practicePool, type Rng } from './select';

/**
 * Independent practice, no AI: a request like "give me 10 medium JOIN questions" is parsed and queued by plain code.
 * The model is only used afterwards, and only when the learner asks for an explanation or help.
 */
export interface PracticeRequest { count: number; difficulty?: Difficulty; concepts: string[]; label: string }

const TOPICS: [RegExp, string[], string][] = [
  [/\bself[- ]?joins?\b/, ['selfjoin'], 'self joins'],
  [/\b(anti[- ]?joins?|not exists|missing rows?)\b/, ['antijoin', 'exists'], 'anti-joins'],
  [/\bjoins?\b|\binner\b|\bouter\b/, ['inner', 'outer', 'multitable', 'antijoin', 'selfjoin', 'onwhere', 'cardinality', 'manymany', 'rangejoin', 'crossjoin'], 'joins'],
  [/\bnulls?\b|\bmissing values?\b|\bunknown\b/, ['nulls', 'aggnulls'], 'NULL handling'],
  [/\bwindows?\b|\bover\s*\(|\bpartition/, ['partition', 'ranking', 'offsets', 'frames', 'running', 'growth', 'topn'], 'window functions'],
  [/\brank(?:ing|s)?\b|\btop[- ]?n\b|\btop \d+\b|\bleaderboards?\b/, ['ranking', 'topn'], 'ranking and top-N'],
  [/\brunning (?:total|sum)s?\b|\bcumulative\b|\bmoving\b/, ['running', 'frames'], 'running totals'],
  [/\bdates?\b|\btimes?\b|\bcalendar\b|\bmonths?\b/, ['dates'], 'dates'],
  [/\bstrings?\b|\btext\b|\bsubstr|\bconcat/, ['strings'], 'strings'],
  [/\bdedup\w*|\bduplicates?\b|\bdistinct\b|\bunique\b/, ['dedup', 'distinct', 'dupcount'], 'duplicates'],
  [/\bcorrelated\b/, ['correlated', 'exists'], 'correlated subqueries'],
  [/\brecursive\b|\bhierarch\w*|\btrees?\b/, ['recursive', 'hierarchy'], 'recursive queries'],
  [/\bctes?\b|\bwith clauses?\b|\bcommon table\b/, ['cte', 'recursive'], 'CTEs'],
  [/\bsub-?quer(?:y|ies)\b/, ['scalar', 'insub', 'exists', 'correlated'], 'subqueries'],
  [/\bgaps?\b|\bislands?\b|\bstreaks?\b|\bconsecutive\b/, ['gaps', 'streaks'], 'gaps and streaks'],
  [/\bgroup(?:ing)?(?: by)?\b|\bhaving\b|\baggregat\w*|\bcount(?:ing)?\b|\bsum\b|\baverages?\b/, ['aggregates', 'counting', 'grouping', 'having', 'conditional', 'aggnulls'], 'aggregation'],
  [/\bcase\b|\bconditional\b|\bif\b/, ['casewhen', 'conditional'], 'CASE expressions'],
  [/\bfilter\w*|\bwhere\b|\bselecting\b|\bbasics?\b/, ['comparison', 'logic', 'precedence', 'ranges', 'select'], 'filtering'],
  [/\bsort\w*|\border by\b|\bpaging\b|\blimit\b/, ['sorting', 'paging'], 'sorting'],
  [/\bunion\b|\bintersect\b|\bexcept\b|\bset operations?\b/, ['setops'], 'set operations'],
];
const DIFF: [RegExp, Difficulty][] = [[/\b(easy|beginner|simple|basic|starter)\b/, 'easy'], [/\b(medium|intermediate|moderate)\b/, 'medium'], [/\b(hard|advanced|difficult|tough|challenging)\b/, 'hard']];
const WORD_COUNT: Record<string, number> = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, ten: 10, twelve: 12, fifteen: 15, twenty: 20 };
const NOUN = /\b(questions?|exercises?|problems?|challenges?|drills?|queries)\b/;
// Wanting something new/AI-made is generation, which is a different path.
const GENERATE = /\b(generate|fresh|brand[- ]new|custom|unseen|ai[- ]made|invent|make up|create)\b|\bnew (question|exercise|problem)/;
const INTERVIEW = /\b(interview|mock)\b/;

export function parsePracticeRequest(raw: string): PracticeRequest | null {
  const t = raw.toLowerCase();
  if (t.length > 160 || GENERATE.test(t) || INTERVIEW.test(t) || TEACH.test(t) || ASK_FIRST.test(t)) return null;
  const asks = NOUN.test(t) || /\b(practi[sc]e|drill|quiz me|test me|challenge me)\b/.test(t);
  if (!asks) return null;
  let count = 0;
  const num = t.match(/\b(\d{1,2})\b/);
  if (num) count = Number(num[1]);
  else { const w = t.match(/\b(a|one|two|three|four|five|six|seven|eight|ten|twelve|fifteen|twenty)\b(?=[^.?!]{0,30}\b(?:questions?|exercises?|problems?|challenges?))/); if (w) count = WORD_COUNT[w[1]]; else if (/\ba few\b|\bsome\b/.test(t)) count = 5; }
  const concepts = new Set<string>(); const labels: string[] = [];
  for (const [re, ids, label] of TOPICS) if (re.test(t) && !labels.includes(label) && !(label === 'joins' && labels.includes('self joins')) && !(label === 'CTEs' && labels.includes('recursive queries'))) { ids.forEach((c) => concepts.add(c)); labels.push(label); }
  const difficulty = DIFF.find(([re]) => re.test(t))?.[1];
  // Needs a number, or an explicit practice verb with a topic, to count as a practice request rather than casual chat.
  if (!count && !/\b(challenge me|quiz me|test me)\b/.test(t) && !(/\b(practi[sc]e|drill)\b/.test(t) && (labels.length || difficulty))) return null;
  if (!count) count = /\bchallenge me\b|\ba (question|exercise|problem|challenge)\b/.test(t) ? 1 : 5;
  count = Math.max(1, Math.min(30, count));
  return { count, difficulty, concepts: [...concepts], label: `${difficulty ? difficulty + ' ' : ''}${labels.join(' and ') || 'SQL'}` };
}

export interface History { seen: Set<string>; solved: Set<string>; failed: Set<string>; recent: Set<string> }
const FALLBACK_RANK: Record<Difficulty, number> = { easy: 0, medium: 1, hard: 2 };

/**
 * Preference order: unseen > previously failed (revisit weak spots) > solved long ago; recently seen last.
 * Honours the requested difficulty when enough questions exist; reserved interview questions are never used.
 */
export function buildQueue(req: Pick<PracticeRequest, 'count' | 'difficulty' | 'concepts'>, h: History, rng: Rng = Math.random, pool: Exercise[] = practicePool(), reserve: Exercise[] = interviewPool()): Exercise[] {
  const wanted = new Set(req.concepts);
  const onTopic = (list: Exercise[]) => list.filter((e) => !wanted.size || e.concepts.some((c) => wanted.has(c)));
  let cands = onTopic(pool);
  // Soft reserve: interview questions are only borrowed when a topic is too thin, and only ones never attempted.
  if (cands.length < req.count) cands = [...cands, ...onTopic(reserve).filter((e) => !h.seen.has(e.id))];
  if (req.difficulty) {
    const exact = cands.filter((e) => e.difficulty === req.difficulty);
    cands = exact.length >= req.count ? exact : [...exact, ...cands.filter((e) => e.difficulty !== req.difficulty && Math.abs(FALLBACK_RANK[e.difficulty] - FALLBACK_RANK[req.difficulty!]) === 1)];
  }
  const score = (e: Exercise) => {
    const overlap = wanted.size ? e.concepts.filter((c) => wanted.has(c)).length : 0;
    return (h.seen.has(e.id) ? 0 : 5) + (h.failed.has(e.id) ? 3 : 0) - (h.solved.has(e.id) ? 3 : 0) - (h.recent.has(e.id) ? 4 : 0) + overlap + (req.difficulty && e.difficulty === req.difficulty ? 2 : 0) + rng() * 1.5;
  };
  const picked = cands.map((e) => ({ e, s: score(e) })).sort((a, b) => b.s - a.s).slice(0, req.count).map((x) => x.e);
  // Without a requested level, ease in: easier first.
  return req.difficulty ? picked : picked.sort((a, b) => FALLBACK_RANK[a.difficulty] - FALLBACK_RANK[b.difficulty]);
}

export interface RunResult { id: string; title: string; concepts: string[]; outcome: 'solved' | 'helped' | 'skipped' | 'unsolved'; attempts: number }

/** Deterministic wrap-up built from what happened; every number comes from RunResult rows. */
export function runSummary(label: string, results: RunResult[], planned: number, aiRequests: number): { text: string; weak: string[] } {
  const n = (o: RunResult['outcome']) => results.filter((r) => r.outcome === o).length;
  const weakCount = new Map<string, number>();
  for (const r of results) if (r.outcome !== 'solved') for (const c of r.concepts.slice(0, 2)) weakCount.set(c, (weakCount.get(c) ?? 0) + 1);
  const weak = [...weakCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([c]) => c);
  const rows: [string, number][] = [['Solved on your own', n('solved')], ['Solved with help', n('helped')], ['Skipped', n('skipped')], ['Not solved', n('unsolved')]];
  const lines = [`**${label}: ${results.length} of ${planned} done**`, rows.filter(([, c]) => c > 0).map(([l, c]) => `- ${l}: ${c}`).join('\n')];
  if (weak.length) lines.push(`Worth another look: ${weak.map(conceptName).join(' and ')}.`);
  if (aiRequests) lines.push(`AI help used ${aiRequests} time${aiRequests === 1 ? '' : 's'}.`);
  return { text: lines.filter(Boolean).join('\n\n'), weak };
}

export const poolStats = () => ({ total: BANK.length, practice: practicePool().length });

/** Fills a short queue with verified pattern instances (distinct patterns and themes first). Async: expected results come from the SQL engine. */
export async function topUpWithPatterns(req: Pick<PracticeRequest, 'difficulty' | 'concepts' | 'label'>, need: number, have: Exercise[], execute: Executor, rng: Rng = Math.random): Promise<Exercise[]> {
  const { matchPatterns, PATTERNS, THEMES, instantiate } = await import('../content/patterns');
  let cands = req.concepts.length ? matchPatterns([...req.concepts, ...req.label.split(' ')], req.difficulty) : [...PATTERNS];
  if (req.concepts.length) cands = cands.filter((p) => p.concepts.some((c) => req.concepts.includes(c)));
  if (req.difficulty) { const same = cands.filter((p) => p.difficulty === req.difficulty); if (same.length) cands = same; }
  if (!cands.length) return [];
  const out: Exercise[] = [];
  const seenPrompt = new Set(have.map((e) => e.prompt));
  for (let i = 0; i < need * 3 && out.length < need; i++) {
    const pat = cands[i % cands.length];
    const theme = THEMES[Math.floor(rng() * THEMES.length)];
    const e = await instantiate({ pattern: pat.id, theme: theme.id }, execute);
    if (e && !seenPrompt.has(e.prompt)) { seenPrompt.add(e.prompt); out.push(e); }
  }
  return out;
}
