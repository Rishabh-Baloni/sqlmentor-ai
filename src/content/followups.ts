import quiz from './quiz.json';
import type { Exercise } from './types';

/**
 * Predefined interview follow-ups. No model call: each is a multiple-choice question with a fixed answer.
 * They are scored separately from the SQL (which only the evaluator judges) and labelled either
 * "verified by running SQL" (the 8 ported predict/debug items, whose results were executed) or "predefined".
 */
export type FollowKind = 'why' | 'nulls' | 'duplicates' | 'ties' | 'alternative' | 'predict';
export interface FollowUp { id: string; kind: FollowKind; question: string; code?: string; options: string[]; correctIndex: number; explanation: string; runChecked: boolean; concepts: string[] }
export interface FollowUpResult { id: string; kind: FollowKind; question: string; picked: string; correct: string; right: boolean; explanation: string; runChecked: boolean }

const f = (id: string, kind: FollowKind, concepts: string[], question: string, options: [string, string, string], correctIndex: number, explanation: string): FollowUp => ({ id, kind, concepts, question, options, correctIndex, explanation, runChecked: false });

export const FOLLOWUPS: FollowUp[] = [
  f('fu-null-compare', 'nulls', ['nulls', 'comparison', 'outer', 'antijoin', 'aggnulls'], 'A column can hold NULL. What does WHERE col <> \'x\' do with the rows where col is NULL?', ['It skips them, because the comparison is unknown rather than true', 'It returns them, because NULL is different from \'x\'', 'It raises an error'], 0, 'Any comparison with NULL is unknown, and WHERE keeps only rows where the condition is true. Use IS NULL / IS NOT NULL to test for missing values.'),
  f('fu-null-count', 'nulls', ['aggnulls', 'counting', 'aggregates', 'grouping'], 'How does COUNT(col) differ from COUNT(*)?', ['COUNT(col) skips rows where col is NULL; COUNT(*) counts every row', 'They always return the same number', 'COUNT(*) skips NULL rows; COUNT(col) counts every row'], 0, 'COUNT(*) counts rows; COUNT(col) counts only the non-NULL values of col.'),
  f('fu-null-coalesce', 'nulls', ['casewhen', 'expressions', 'conditional'], 'What does COALESCE(a, 0) return when a is NULL?', ['0', 'NULL', 'An error'], 0, 'COALESCE returns its first non-NULL argument.'),
  f('fu-dup-count', 'duplicates', ['inner', 'multitable', 'grouping', 'counting', 'cardinality', 'manymany'], 'A join repeats each customer once per order. To count customers (not orders) you should use…', ['COUNT(DISTINCT customer_id)', 'COUNT(*)', 'SUM(customer_id)'], 0, 'Joining one-to-many repeats the "one" side; COUNT(DISTINCT key) counts each entity once.'),
  f('fu-dup-distinct', 'duplicates', ['distinct', 'dedup', 'dupcount', 'setops'], 'Which keyword removes exact duplicate rows from a query result?', ['ORDER BY', 'SELECT DISTINCT', 'LIMIT 1'], 1, 'SELECT DISTINCT keeps one copy of each identical result row.'),
  f('fu-dup-keep-one', 'duplicates', ['dedup', 'partition', 'topn'], 'To keep exactly one row per group (say the newest), which approach is reliable?', ['ROW_NUMBER() OVER (PARTITION BY group ORDER BY newest DESC, id) and keep 1', 'GROUP BY group and SELECT every other column', 'DISTINCT on all columns'], 0, 'ROW_NUMBER with a complete ORDER BY picks one whole row per group deterministically.'),
  f('fu-ties-limit', 'ties', ['topn', 'sorting', 'paging', 'ranking'], 'You take the top 3 by score with ORDER BY score DESC LIMIT 3, and two rows tie for 3rd. What happens?', ['Only one of the tied rows is returned unless you add a tie-break or use RANK', 'Both tied rows are always returned', 'The database raises an error'], 0, 'LIMIT cuts by row count. Tied rows beyond the limit are dropped arbitrarily unless ORDER BY has a tie-break, or you use RANK / DENSE_RANK.'),
  f('fu-ties-dense', 'ties', ['ranking', 'partition', 'topn'], 'Which function gives tied rows the same rank and does NOT skip the next rank?', ['RANK', 'ROW_NUMBER', 'DENSE_RANK'], 2, 'DENSE_RANK has no gaps after ties; RANK skips; ROW_NUMBER never ties.'),
  f('fu-ties-order', 'ties', ['sorting', 'running', 'frames', 'offsets'], 'Why add a unique column (like id) at the end of an ORDER BY inside a window?', ['So rows with equal sort values still have a fixed order', 'To make the query run faster', 'Because SQL requires a primary key there'], 0, 'Without a final unique tie-break, rows with equal keys are peers and the result can be ambiguous.'),
  f('fu-alt-antijoin', 'alternative', ['antijoin', 'outer', 'exists', 'insub'], 'Besides LEFT JOIN … WHERE right.id IS NULL, which technique also finds rows with no match?', ['CROSS JOIN', 'NOT EXISTS (correlated subquery)', 'UNION ALL'], 1, 'NOT EXISTS is the usual alternative; unlike NOT IN it is safe when the subquery can return NULL.'),
  f('fu-alt-correlated', 'alternative', ['correlated', 'scalar', 'subqueries'], 'What makes a subquery "correlated"?', ['It uses columns from the outer query and is evaluated per outer row', 'It always returns exactly one row', 'It is written in a WITH clause'], 0, 'A correlated subquery refers to the outer row, so its result can differ for each outer row.'),
  f('fu-alt-window', 'alternative', ['partition', 'frames', 'running', 'ranking', 'offsets', 'growth'], 'Unlike GROUP BY, a window function…', ['Keeps every input row and adds a computed column', 'Always collapses rows into one per group', 'Can only be used with ORDER BY'], 0, 'Window functions compute across related rows without collapsing them.'),
  f('fu-alt-cte', 'alternative', ['cte', 'recursive', 'multistage', 'hierarchy'], 'What is the main benefit of a CTE (WITH …)?', ['It names an intermediate result so the query reads in steps', 'It makes any query faster', 'It permanently stores the result'], 0, 'A CTE is a named, temporary step; it improves clarity (and enables recursion), not speed by itself.'),
  f('fu-why-edges', 'why', ['select', 'filtering', 'logic', 'comparison', 'precedence', 'ranges', 'keys', 'division', 'casewhen'], 'Two queries give identical results on the sample data. Why might one still be wrong?', ['The sample may lack edge cases such as NULLs, ties or duplicates', 'SQL results change randomly', 'The longer query is always wrong'], 0, 'Correctness means right on all valid data; hidden datasets exist to expose queries that only fit the sample.'),
  f('fu-why-order', 'why', ['sorting', 'paging', 'dates', 'strings', 'select'], 'When is the row order of a result guaranteed?', ['Only when the query has an ORDER BY', 'Always, by primary key', 'Always, in insertion order'], 0, 'Without ORDER BY, row order is unspecified, even if it looks stable.'),
  f('fu-why-dates', 'why', ['dates', 'strings', 'rangejoin', 'gaps', 'streaks'], 'Why do ISO dates like 2025-03-09 sort and compare correctly as plain text?', ['The most significant part (year) comes first, with fixed-width fields', 'SQLite stores them as numbers', 'They do not: you must always convert them'], 0, 'Fixed-width year-month-day text sorts in date order.'),
  f('fu-why-having', 'why', ['having', 'grouping', 'conditional', 'aggregates'], 'Why can\'t you write WHERE COUNT(*) > 2?', ['WHERE filters rows before grouping; conditions on aggregates go in HAVING', 'COUNT is not allowed in SQL', 'It works fine'], 0, 'Aggregates exist only after grouping, so they are filtered with HAVING.'),
];

const fromQuiz: FollowUp[] = (quiz.items as { id: string; topic: string; format: string; concept: string | null; prompt: string; code: string | null; options: string[]; answer: number; explanation: string; checked: boolean }[])
  .filter((q) => q.format !== 'choice' || q.topic === 'reasoning' || true)
  .map((q) => ({
    id: q.id, kind: (q.format === 'choice' ? 'why' : 'predict') as FollowKind, question: q.prompt, code: q.code ?? undefined, options: q.options.slice(0, 4), correctIndex: q.answer,
    explanation: q.explanation, runChecked: q.checked,
    concepts: q.concept === 'aggregates' ? ['aggnulls', 'aggregates', 'counting'] : q.concept === 'outer' ? ['outer', 'cardinality'] : q.concept === 'exists' ? ['exists', 'antijoin', 'insub'] : q.concept === 'nulls' ? ['nulls'] : [],
  }));

export const ALL_FOLLOWUPS: FollowUp[] = [...fromQuiz, ...FOLLOWUPS];

const rngFrom = (s: string) => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h ^= h >>> 13; return ((h >>> 0) % 10000) / 10000; }; };

/** The learner sees options in a fixed shuffled order (stable per question and exercise) so the answer is not always first. */
export function shuffled(fu: FollowUp, salt: string): FollowUp {
  const rng = rngFrom(fu.id + salt);
  const idx = fu.options.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
  return { ...fu, options: idx.map((i) => fu.options[i]), correctIndex: idx.indexOf(fu.correctIndex) };
}

/** Picks a follow-up that matches the exercise's concepts, preferring ones not yet used in this interview; always returns one. */
export function followupFor(e: Exercise, used: Set<string>): FollowUp {
  const score = (fu: FollowUp) => (used.has(fu.id) ? -100 : 0) + fu.concepts.filter((c) => e.concepts.includes(c)).length * 3 + (fu.runChecked ? 1 : 0);
  const best = [...ALL_FOLLOWUPS].sort((a, b) => score(b) - score(a) || a.id.localeCompare(b.id));
  const top = best.filter((x) => score(x) === score(best[0]));
  const rng = rngFrom(e.id);
  return shuffled(top[Math.floor(rng() * top.length)], e.id);
}
