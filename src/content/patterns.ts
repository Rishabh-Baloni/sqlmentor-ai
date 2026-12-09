import { evaluate } from '../grading/evaluate';
import type { Executor } from '../engine/types';
import { setupSql } from './setupSql';
import type { AuthoredCell, Dataset, Difficulty, Exercise, Table } from './types';

/**
 * Reusable, deterministic question patterns. A pattern fixes the SEMANTICS (what is asked, the reference and an
 * independently written alternative, the classic wrong answers); a theme supplies the scenario and vocabulary;
 * a seed supplies parameters and data. Every instance is verified before it is offered: reference and alternative
 * must agree on every dataset, every wrong query must be rejected, and hidden data must differ from the sample.
 * Instances are pure functions of their id, so nothing needs storing to reopen one.
 */
export type Rng = () => number;
export const seeded = (seed: number): Rng => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

export interface Theme {
  id: string; P: string; parent: string; pgroup: string; groups: [string, string, string]; since: string;
  C: string; child: string; children: string; fk: string; day: string; val: string; kind: string; kinds: [string, string, string]; bonus: string;
}
export const THEMES: Theme[] = [
  { id: 'shop', P: 'customers', parent: 'customer', pgroup: 'city', groups: ['Pune', 'Leeds', 'Oslo'], since: 'signed_up', C: 'orders', child: 'order', children: 'orders', fk: 'customer_id', day: 'placed', val: 'amount', kind: 'status', kinds: ['paid', 'refunded', 'pending'], bonus: 'tip' },
  { id: 'library', P: 'members', parent: 'member', pgroup: 'branch', groups: ['north', 'south', 'east'], since: 'joined', C: 'loans', child: 'loan', children: 'loans', fk: 'member_id', day: 'loaned', val: 'fee', kind: 'state', kinds: ['returned', 'late', 'lost'], bonus: 'discount' },
  { id: 'clinic', P: 'patients', parent: 'patient', pgroup: 'ward', groups: ['alpha', 'beta', 'gamma'], since: 'admitted', C: 'visits', child: 'visit', children: 'visits', fk: 'patient_id', day: 'visited', val: 'cost', kind: 'outcome', kinds: ['healed', 'review', 'referred'], bonus: 'waiver' },
  { id: 'school', P: 'students', parent: 'student', pgroup: 'house', groups: ['red', 'blue', 'green'], since: 'enrolled', C: 'submissions', child: 'submission', children: 'submissions', fk: 'student_id', day: 'submitted', val: 'score', kind: 'grade', kinds: ['pass', 'resit', 'fail'], bonus: 'extra' },
  { id: 'streaming', P: 'users', parent: 'user', pgroup: 'country', groups: ['india', 'norway', 'chile'], since: 'registered', C: 'plays', child: 'play', children: 'plays', fk: 'user_id', day: 'played', val: 'minutes', kind: 'device', kinds: ['phone', 'tv', 'laptop'], bonus: 'skipped' },
  { id: 'fleet', P: 'drivers', parent: 'driver', pgroup: 'depot', groups: ['east', 'west', 'hub'], since: 'hired', C: 'trips', child: 'trip', children: 'trips', fk: 'driver_id', day: 'trip_day', val: 'distance', kind: 'route', kinds: ['city', 'coast', 'hill'], bonus: 'toll' },
];

const FIRST = ['Ana', 'Bo', 'Cai', 'Dee', 'Eve', 'Fay', 'Gus', 'Hal', 'Ivy', 'Jo', 'Kim', 'Lou'];
const LAST = ['Diaz', 'Chen', 'Ito', 'Roy', 'Lin', 'Gold', 'Hart', 'Ives', 'Jones', 'Kerr', 'Lee', 'Moss'];

export type Data = { P: AuthoredCell[][]; C: AuthoredCell[][] };
const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);

export const tablesOf = (t: Theme): Table[] => [
  { name: t.P, columns: [{ name: 'id', type: 'INTEGER', primaryKey: true }, { name: 'name', type: 'TEXT', notNull: true }, { name: t.pgroup, type: 'TEXT', notNull: true }, { name: t.since, type: 'TEXT', notNull: true }] },
  { name: t.C, columns: [{ name: 'id', type: 'INTEGER', primaryKey: true }, { name: t.fk, type: 'INTEGER', notNull: true }, { name: t.day, type: 'TEXT', notNull: true }, { name: t.val, type: 'INTEGER', notNull: true }, { name: t.kind, type: 'TEXT', notNull: true }, { name: t.bonus, type: 'INTEGER' }] },
];

/** Random data with planted edge structure: a childless parent, a parent with a 4-day streak and tied top values, a same-day repeat. */
function gen(r: Rng, t: Theme, parents: number, maxKids: number, months: number[]): Data {
  const off = Math.floor(r() * 12);
  const P: AuthoredCell[][] = [];
  for (let i = 1; i <= parents; i++) P.push([i, `${FIRST[(i * 3 + off) % 12]} ${LAST[(i * 5 + off) % 12]}`, t.groups[Math.floor(r() * 3)], addDays('2025-01-01', Math.floor(r() * 25) + months[0] * 30)]);
  const kids: AuthoredCell[][] = [];
  const mk = (p: number, day: string, val: number): AuthoredCell[] => [0, p, day, val, t.kinds[Math.floor(r() * 3)], r() < 0.35 ? null : 1 + Math.floor(r() * 5)];
  const rd = () => { const m = months[Math.floor(r() * months.length)]; return addDays('2025-01-01', m * 30 + Math.floor(r() * 26)); };
  for (let p = 1; p <= parents; p++) {
    if (p === parents && parents >= 3) continue; // childless parent
    if (p === 1) { const d0 = addDays('2025-01-01', months[0] * 30 + 3 + Math.floor(r() * 10)); [40, 40, 30, 20].forEach((v, i) => kids.push(mk(1, addDays(d0, i), v))); continue; }
    const n = 1 + Math.floor(r() * maxKids);
    for (let i = 0; i < n; i++) kids.push(mk(p, rd(), 5 * (1 + Math.floor(r() * 8))));
    if (p === 2 && kids.filter((k) => k[1] === 2).length >= 2) { const mine = kids.filter((k) => k[1] === 2); mine[1][2] = mine[0][2]; } // same-day repeat
  }
  for (let i = kids.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [kids[i], kids[j]] = [kids[j], kids[i]]; }
  kids.forEach((k, i) => { k[0] = i + 1; });
  return { P, C: kids };
}

export interface Spec { title: string; prompt: string; reference: string; alt: string; wrong: string[]; orderBy: number[] | null; hints: string[]; explanation: string }
export interface Built { shape?: (d: Data) => void; spec: (d: Data) => Spec }
export interface Pattern { id: string; name: string; difficulty: Difficulty; area: string; concepts: string[]; keywords: string; months?: number[]; make: (t: Theme, r: Rng) => Built }

const all = (n: number) => Array.from({ length: n }, (_, i) => i);
const pick = <T,>(r: Rng, xs: T[]): T => xs[Math.floor(r() * xs.length)];

export const PATTERNS: Pattern[] = [
  { id: 'top-n-per-group', name: 'Top N per group', difficulty: 'medium', area: 'patterns', concepts: ['topn', 'partition', 'ranking'], keywords: 'top best highest per each group rank',
    make: (t, r) => { const n = pick(r, [2, 3]); return { spec: () => ({
      title: `Top ${n} ${t.children} per ${t.parent}`,
      prompt: `For each ${t.parent} list their ${n} highest-${t.val} ${t.children} (higher ${t.val} first; on equal ${t.val} the lower id first). Show the ${t.parent}'s name, the ${t.child} id and its ${t.val}, ordered by name, then ${t.val} from high to low, then id.`,
      reference: `SELECT name, id, ${t.val} FROM (SELECT p.name AS name, c.id AS id, c.${t.val} AS ${t.val}, ROW_NUMBER() OVER (PARTITION BY p.id ORDER BY c.${t.val} DESC, c.id) AS rn FROM ${t.P} p JOIN ${t.C} c ON c.${t.fk} = p.id) WHERE rn <= ${n} ORDER BY name, ${t.val} DESC, id`,
      alt: `SELECT p.name AS name, c.id AS id, c.${t.val} AS ${t.val} FROM ${t.P} p JOIN ${t.C} c ON c.${t.fk} = p.id WHERE (SELECT COUNT(*) FROM ${t.C} x WHERE x.${t.fk} = c.${t.fk} AND (x.${t.val} > c.${t.val} OR (x.${t.val} = c.${t.val} AND x.id < c.id))) < ${n} ORDER BY p.name, c.${t.val} DESC, c.id`,
      wrong: [`SELECT p.name AS name, c.id AS id, c.${t.val} AS ${t.val} FROM ${t.P} p JOIN ${t.C} c ON c.${t.fk} = p.id ORDER BY c.${t.val} DESC, c.id LIMIT ${n}`],
      orderBy: all(3), hints: ['Number each group\'s rows, best first.', 'Keep rows whose number is at most N.'], explanation: 'ROW_NUMBER restarts per group; a complete ORDER BY (value, then id) makes the cut deterministic.' }) }; } },
  { id: 'above-own-average', name: 'Above own group average', difficulty: 'medium', area: 'subqueries', concepts: ['correlated', 'aggregates', 'scalar'], keywords: 'above average correlated greater than own mean',
    make: (t) => ({ spec: () => ({
      title: `${cap(t.children)} above the ${t.parent}'s own average`,
      prompt: `List the ${t.children} whose ${t.val} is higher than the average ${t.val} of the same ${t.parent}. Show the ${t.child} id, the ${t.parent}'s name and the ${t.val}, ordered by id.`,
      reference: `SELECT c.id AS id, p.name AS name, c.${t.val} AS ${t.val} FROM ${t.C} c JOIN ${t.P} p ON p.id = c.${t.fk} WHERE c.${t.val} > (SELECT AVG(x.${t.val}) FROM ${t.C} x WHERE x.${t.fk} = c.${t.fk}) ORDER BY c.id`,
      alt: `SELECT c.id AS id, p.name AS name, c.${t.val} AS ${t.val} FROM ${t.C} c JOIN ${t.P} p ON p.id = c.${t.fk} JOIN (SELECT ${t.fk} AS f, AVG(${t.val}) AS m FROM ${t.C} GROUP BY ${t.fk}) a ON a.f = c.${t.fk} WHERE c.${t.val} > a.m ORDER BY c.id`,
      wrong: [`SELECT c.id AS id, p.name AS name, c.${t.val} AS ${t.val} FROM ${t.C} c JOIN ${t.P} p ON p.id = c.${t.fk} WHERE c.${t.val} > (SELECT AVG(${t.val}) FROM ${t.C}) ORDER BY c.id`],
      orderBy: [0], hints: ['The inner query must use the outer row\'s group.'], explanation: 'A correlated subquery recomputes the average for each row\'s own group.' }) }) },
  { id: 'never-of-kind', name: 'Anti-join on a condition', difficulty: 'medium', area: 'joins', concepts: ['antijoin', 'exists', 'outer'], keywords: 'never no without missing none not exists anti join',
    make: (t, r) => { const k = pick(r, t.kinds); return { spec: () => ({
      title: `${cap(t.parent)}s with no ${k} ${t.child}`,
      prompt: `List the names of ${t.parent}s who have never had a ${t.child} with ${t.kind} '${k}' (including ${t.parent}s with no ${t.children} at all). Order by name.`,
      reference: `SELECT name FROM ${t.P} p WHERE NOT EXISTS (SELECT 1 FROM ${t.C} c WHERE c.${t.fk} = p.id AND c.${t.kind} = '${k}') ORDER BY name`,
      alt: `SELECT p.name AS name FROM ${t.P} p LEFT JOIN ${t.C} c ON c.${t.fk} = p.id AND c.${t.kind} = '${k}' WHERE c.id IS NULL ORDER BY p.name`,
      wrong: [`SELECT name FROM ${t.P} p WHERE NOT EXISTS (SELECT 1 FROM ${t.C} c WHERE c.${t.fk} = p.id) ORDER BY name`, `SELECT DISTINCT p.name AS name FROM ${t.P} p JOIN ${t.C} c ON c.${t.fk} = p.id WHERE c.${t.kind} <> '${k}' ORDER BY p.name`],
      orderBy: [0], hints: ['Put the kind condition inside the NOT EXISTS (or the ON), not in WHERE.'], explanation: 'The condition belongs to the match; parents with no match are the answer.' }) }; } },
  { id: 'conditional-counts', name: 'Conditional counts side by side', difficulty: 'easy', area: 'aggregation', concepts: ['conditional', 'grouping', 'counting'], keywords: 'count each kind status side by side pivot conditional',
    make: (t, r) => { const [a, b] = shuffle(r, [...t.kinds]).slice(0, 2); return { spec: () => ({
      title: `${cap(t.parent)}s: ${a} versus ${b}`,
      prompt: `For each ${t.parent} that has ${t.children}, show their name, how many of their ${t.children} have ${t.kind} '${a}' and how many have '${b}'. Order by name.`,
      reference: `SELECT p.name AS name, SUM(CASE WHEN c.${t.kind} = '${a}' THEN 1 ELSE 0 END) AS n_${a}, SUM(CASE WHEN c.${t.kind} = '${b}' THEN 1 ELSE 0 END) AS n_${b} FROM ${t.P} p JOIN ${t.C} c ON c.${t.fk} = p.id GROUP BY p.id, p.name ORDER BY p.name`,
      alt: `SELECT p.name AS name, (SELECT COUNT(*) FROM ${t.C} x WHERE x.${t.fk} = p.id AND x.${t.kind} = '${a}') AS n_${a}, (SELECT COUNT(*) FROM ${t.C} x WHERE x.${t.fk} = p.id AND x.${t.kind} = '${b}') AS n_${b} FROM ${t.P} p WHERE EXISTS (SELECT 1 FROM ${t.C} y WHERE y.${t.fk} = p.id) ORDER BY p.name`,
      wrong: [`SELECT p.name AS name, COUNT(*) AS n_${a}, COUNT(*) AS n_${b} FROM ${t.P} p JOIN ${t.C} c ON c.${t.fk} = p.id GROUP BY p.id, p.name ORDER BY p.name`],
      orderBy: [0], hints: ['SUM(CASE WHEN ... THEN 1 ELSE 0 END) counts matching rows.'], explanation: 'Conditional aggregation gives several filtered counts in one grouped pass.' }) }; } },
  { id: 'running-total', name: 'Running total per group', difficulty: 'medium', area: 'windows', concepts: ['running', 'frames', 'partition'], keywords: 'running cumulative total sum so far window',
    make: (t) => ({ spec: () => ({
      title: `Running ${t.val} per ${t.parent}`,
      prompt: `For every ${t.child} show the ${t.parent}'s name, the ${t.child} id, its ${t.day} and the running total of that ${t.parent}'s ${t.val} up to and including it (ordered by ${t.day}, then id). Order by name, ${t.day}, id.`,
      reference: `SELECT p.name AS name, c.id AS id, c.${t.day} AS ${t.day}, SUM(c.${t.val}) OVER (PARTITION BY c.${t.fk} ORDER BY c.${t.day}, c.id) AS running FROM ${t.C} c JOIN ${t.P} p ON p.id = c.${t.fk} ORDER BY p.name, c.${t.day}, c.id`,
      alt: `SELECT p.name AS name, c.id AS id, c.${t.day} AS ${t.day}, (SELECT SUM(x.${t.val}) FROM ${t.C} x WHERE x.${t.fk} = c.${t.fk} AND (x.${t.day} < c.${t.day} OR (x.${t.day} = c.${t.day} AND x.id <= c.id))) AS running FROM ${t.C} c JOIN ${t.P} p ON p.id = c.${t.fk} ORDER BY p.name, c.${t.day}, c.id`,
      wrong: [`SELECT p.name AS name, c.id AS id, c.${t.day} AS ${t.day}, SUM(c.${t.val}) OVER (PARTITION BY c.${t.fk} ORDER BY c.${t.day}) AS running FROM ${t.C} c JOIN ${t.P} p ON p.id = c.${t.fk} ORDER BY p.name, c.${t.day}, c.id`],
      orderBy: [0, 2, 1], hints: ['SUM(...) OVER (PARTITION BY ... ORDER BY ...) accumulates.', 'Rows on the same day need the id as a tie-break.'], explanation: 'Without a full tie-break, same-day rows are peers and share one running total.' }) }) },
  { id: 'dedupe-keep-first', name: 'Duplicates to remove', difficulty: 'medium', area: 'patterns', concepts: ['dedup', 'partition'], keywords: 'duplicate repeated same day remove delete dedup keep first',
    make: (t) => ({ spec: () => ({
      title: `Duplicate ${t.children} to remove`,
      prompt: `The same ${t.parent} sometimes has two ${t.children} on the same ${t.day}. Keep the lowest id of each ${t.parent}-and-${t.day} and list the ids of the extra copies, in order.`,
      reference: `SELECT id FROM (SELECT id, ROW_NUMBER() OVER (PARTITION BY ${t.fk}, ${t.day} ORDER BY id) AS rn FROM ${t.C}) WHERE rn > 1 ORDER BY id`,
      alt: `SELECT id FROM ${t.C} WHERE id NOT IN (SELECT MIN(id) FROM ${t.C} GROUP BY ${t.fk}, ${t.day}) ORDER BY id`,
      wrong: [`SELECT id FROM (SELECT id, ROW_NUMBER() OVER (PARTITION BY ${t.fk} ORDER BY id) AS rn FROM ${t.C}) WHERE rn > 1 ORDER BY id`],
      orderBy: [0], hints: ['What identifies a duplicate? Two columns together.'], explanation: 'Number rows inside each duplicate group; every row after the first is a copy.' }) }) },
  { id: 'month-over-month', name: 'Change from the previous month', difficulty: 'hard', area: 'patterns', concepts: ['growth', 'offsets', 'dates', 'multistage'], keywords: 'month over month change growth previous calendar monthly',
    months: [0, 2, 3],
    make: (t) => ({ spec: () => ({
      title: `Monthly ${t.val} and its change`,
      prompt: `For each month (like 2025-03) with ${t.children}, show the total ${t.val} and the change from the previous CALENDAR month. If the previous calendar month had no ${t.children}, the change is NULL. Order by month.`,
      reference: `WITH m AS (SELECT strftime('%Y-%m', ${t.day}) AS month, SUM(${t.val}) AS total FROM ${t.C} GROUP BY 1) SELECT c.month AS month, c.total AS total, c.total - p.total AS change FROM m c LEFT JOIN m p ON p.month = strftime('%Y-%m', date(c.month || '-01', '-1 month')) ORDER BY c.month`,
      alt: `WITH m AS (SELECT strftime('%Y-%m', ${t.day}) AS month, SUM(${t.val}) AS total FROM ${t.C} GROUP BY 1), l AS (SELECT month, total, LAG(month) OVER (ORDER BY month) AS pm, LAG(total) OVER (ORDER BY month) AS pt FROM m) SELECT month, total, CASE WHEN pm = strftime('%Y-%m', date(month || '-01', '-1 month')) THEN total - pt END AS change FROM l ORDER BY month`,
      wrong: [`WITH m AS (SELECT strftime('%Y-%m', ${t.day}) AS month, SUM(${t.val}) AS total FROM ${t.C} GROUP BY 1) SELECT month, total, total - LAG(total) OVER (ORDER BY month) AS change FROM m ORDER BY month`],
      orderBy: [0], hints: ['Total per month first, in a CTE.', 'Find the previous CALENDAR month and join to it.'], explanation: 'LAG compares with the previous existing row; joining on the previous calendar month respects gaps.' }) }) },
  { id: 'rank-with-ties', name: 'Rank with ties', difficulty: 'medium', area: 'windows', concepts: ['ranking', 'multistage', 'grouping'], keywords: 'rank leaderboard ties dense position standings',
    make: (t, r) => { const dense = r() < 0.5; return {
      shape: (d) => { // make the two smallest totals tie so the rank rule matters
        const tot = new Map<number, number>(); for (const c of d.C) tot.set(c[1] as number, (tot.get(c[1] as number) ?? 0) + (c[3] as number));
        const ids = [...tot.keys()].sort((a, b) => tot.get(b)! - tot.get(a)!); if (ids.length < 3) return;
        const hi = ids[1], lo = ids[2]; const gap = tot.get(hi)! - tot.get(lo)!;
        if (gap > 0) { const kid = [...d.C].reverse().find((c) => c[1] === lo); if (kid) kid[3] = (kid[3] as number) + gap; }
      },
      spec: () => ({
      title: `${cap(t.parent)} standings (${dense ? 'dense' : 'standard'} ranking)`,
      prompt: `Rank ${t.parent}s that have ${t.children} by their total ${t.val}, highest first. ${dense ? `${cap(t.parent)}s with equal totals share a rank and the next rank is NOT skipped` : `${cap(t.parent)}s with equal totals share a rank and the next rank IS skipped`}. Show name, total and rank_no, ordered by rank_no then name.`,
      reference: `WITH s AS (SELECT p.name AS name, SUM(c.${t.val}) AS total FROM ${t.P} p JOIN ${t.C} c ON c.${t.fk} = p.id GROUP BY p.id, p.name) SELECT name, total, ${dense ? 'DENSE_RANK' : 'RANK'}() OVER (ORDER BY total DESC) AS rank_no FROM s ORDER BY rank_no, name`,
      alt: `WITH s AS (SELECT p.name AS name, SUM(c.${t.val}) AS total FROM ${t.P} p JOIN ${t.C} c ON c.${t.fk} = p.id GROUP BY p.id, p.name) SELECT name, total, ${dense ? '(SELECT COUNT(DISTINCT o.total) FROM s o WHERE o.total > s.total) + 1' : '1 + (SELECT COUNT(*) FROM s o WHERE o.total > s.total)'} AS rank_no FROM s ORDER BY rank_no, name`,
      wrong: [`WITH s AS (SELECT p.name AS name, SUM(c.${t.val}) AS total FROM ${t.P} p JOIN ${t.C} c ON c.${t.fk} = p.id GROUP BY p.id, p.name) SELECT name, total, ${dense ? 'RANK' : 'DENSE_RANK'}() OVER (ORDER BY total DESC) AS rank_no FROM s ORDER BY rank_no, name`, `WITH s AS (SELECT p.name AS name, SUM(c.${t.val}) AS total FROM ${t.P} p JOIN ${t.C} c ON c.${t.fk} = p.id GROUP BY p.id, p.name) SELECT name, total, ROW_NUMBER() OVER (ORDER BY total DESC, name) AS rank_no FROM s ORDER BY rank_no, name`],
      orderBy: [2, 0], hints: ['Aggregate first, rank the aggregated rows second.'], explanation: 'RANK leaves a gap after a tie, DENSE_RANK does not, ROW_NUMBER never ties.' }) }; } },
  { id: 'first-and-last', name: 'First and last per group', difficulty: 'hard', area: 'windows', concepts: ['frames', 'offsets', 'partition'], keywords: 'first last earliest latest frame first_value last_value',
    make: (t) => ({ spec: () => ({
      title: `First and last ${t.child} per ${t.parent}`,
      prompt: `For each ${t.parent} with ${t.children} show their name and the id of their first and of their last ${t.child} (by ${t.day}, then id). One ${t.child} means the same id twice. Order by name.`,
      reference: `SELECT DISTINCT p.name AS name, FIRST_VALUE(c.id) OVER w AS first_id, LAST_VALUE(c.id) OVER w AS last_id FROM ${t.C} c JOIN ${t.P} p ON p.id = c.${t.fk} WINDOW w AS (PARTITION BY c.${t.fk} ORDER BY c.${t.day}, c.id ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING) ORDER BY p.name`,
      alt: `SELECT p.name AS name, (SELECT id FROM ${t.C} WHERE ${t.fk} = p.id ORDER BY ${t.day}, id LIMIT 1) AS first_id, (SELECT id FROM ${t.C} WHERE ${t.fk} = p.id ORDER BY ${t.day} DESC, id DESC LIMIT 1) AS last_id FROM ${t.P} p WHERE EXISTS (SELECT 1 FROM ${t.C} x WHERE x.${t.fk} = p.id) ORDER BY p.name`,
      wrong: [`SELECT DISTINCT p.name AS name, FIRST_VALUE(c.id) OVER w AS first_id, LAST_VALUE(c.id) OVER w AS last_id FROM ${t.C} c JOIN ${t.P} p ON p.id = c.${t.fk} WINDOW w AS (PARTITION BY c.${t.fk} ORDER BY c.${t.day}, c.id) ORDER BY p.name`],
      orderBy: [0], hints: ['LAST_VALUE needs an explicit frame that reaches the end.'], explanation: 'The default frame stops at the current row, so LAST_VALUE needs UNBOUNDED FOLLOWING.' }) }) },
  { id: 'longest-streak', name: 'Longest run of consecutive days', difficulty: 'hard', area: 'patterns', concepts: ['streaks', 'gaps', 'multistage', 'ranking'], keywords: 'streak consecutive days longest run island gaps',
    make: (t) => ({ spec: () => ({
      title: `Longest streak of consecutive ${t.day} days`,
      prompt: `A streak is a stretch of consecutive calendar days on which a ${t.parent} has at least one ${t.child} (several on one day count as one day). For each ${t.parent} with ${t.children} show their longest streak: name, days and the first day (on equal length take the earliest). Order by name.`,
      reference: `WITH d AS (SELECT DISTINCT ${t.fk} AS f, ${t.day} AS day FROM ${t.C}), g AS (SELECT f, day, julianday(day) - ROW_NUMBER() OVER (PARTITION BY f ORDER BY day) AS grp FROM d), s AS (SELECT f, MIN(day) AS start_day, COUNT(*) AS days FROM g GROUP BY f, grp), r AS (SELECT f, days, start_day, ROW_NUMBER() OVER (PARTITION BY f ORDER BY days DESC, start_day) AS rn FROM s) SELECT p.name AS name, r.days AS days, r.start_day AS start_day FROM r JOIN ${t.P} p ON p.id = r.f WHERE r.rn = 1 ORDER BY p.name`,
      alt: `WITH d AS (SELECT DISTINCT ${t.fk} AS f, ${t.day} AS day FROM ${t.C}), st AS (SELECT f, day AS start_day, (SELECT MIN(e.day) FROM d e WHERE e.f = d.f AND e.day >= d.day AND NOT EXISTS (SELECT 1 FROM d n WHERE n.f = e.f AND n.day = date(e.day, '+1 day'))) AS last_day FROM d WHERE NOT EXISTS (SELECT 1 FROM d p WHERE p.f = d.f AND p.day = date(d.day, '-1 day'))), x AS (SELECT f, start_day, CAST(julianday(last_day) - julianday(start_day) AS INTEGER) + 1 AS days FROM st) SELECT p.name AS name, a.days AS days, a.start_day AS start_day FROM x a JOIN ${t.P} p ON p.id = a.f WHERE NOT EXISTS (SELECT 1 FROM x b WHERE b.f = a.f AND (b.days > a.days OR (b.days = a.days AND b.start_day < a.start_day))) ORDER BY p.name`,
      wrong: [`SELECT p.name AS name, COUNT(DISTINCT c.${t.day}) AS days, MIN(c.${t.day}) AS start_day FROM ${t.C} c JOIN ${t.P} p ON p.id = c.${t.fk} GROUP BY p.id, p.name ORDER BY p.name`],
      orderBy: [0], hints: ['Day minus its row number is constant inside a streak.', 'Count distinct days first.'], explanation: 'date - ROW_NUMBER() labels each unbroken run; group by that label.' }) }) },
  { id: 'having-threshold', name: 'Groups over a threshold', difficulty: 'easy', area: 'aggregation', concepts: ['having', 'grouping', 'aggregates'], keywords: 'having at least more than total count threshold groups',
    make: (t, r) => { const k = pick(r, [2, 3]); let T = 0; return {
      shape: (d) => { if (!T) { const s = new Map<number, number>(), n = new Map<number, number>(); for (const c of d.C) { s.set(c[1] as number, (s.get(c[1] as number) ?? 0) + (c[3] as number)); n.set(c[1] as number, (n.get(c[1] as number) ?? 0) + 1); } const ok = [...s.keys()].filter((p) => (n.get(p) ?? 0) >= k); T = ok.length ? s.get(ok[ok.length - 1])! : 50; } },
      spec: () => ({
      title: `${cap(t.parent)}s with ${k}+ ${t.children} and a big total`,
      prompt: `List ${t.parent}s with at least ${k} ${t.children} whose total ${t.val} is MORE than ${T}. Show name, number of ${t.children} and the total (as total), ordered by name.`,
      reference: `SELECT p.name AS name, COUNT(*) AS n, SUM(c.${t.val}) AS total FROM ${t.P} p JOIN ${t.C} c ON c.${t.fk} = p.id GROUP BY p.id, p.name HAVING COUNT(*) >= ${k} AND SUM(c.${t.val}) > ${T} ORDER BY p.name`,
      alt: `SELECT p.name AS name, (SELECT COUNT(*) FROM ${t.C} x WHERE x.${t.fk} = p.id) AS n, (SELECT SUM(x.${t.val}) FROM ${t.C} x WHERE x.${t.fk} = p.id) AS total FROM ${t.P} p WHERE (SELECT COUNT(*) FROM ${t.C} x WHERE x.${t.fk} = p.id) >= ${k} AND (SELECT SUM(x.${t.val}) FROM ${t.C} x WHERE x.${t.fk} = p.id) > ${T} ORDER BY p.name`,
      wrong: [`SELECT p.name AS name, COUNT(*) AS n, SUM(c.${t.val}) AS total FROM ${t.P} p JOIN ${t.C} c ON c.${t.fk} = p.id GROUP BY p.id, p.name HAVING COUNT(*) >= ${k} AND SUM(c.${t.val}) >= ${T} ORDER BY p.name`],
      orderBy: [0], hints: ['Conditions on aggregates go in HAVING.'], explanation: 'HAVING filters groups after aggregation; "more than" excludes the threshold itself.' }) }; } },
  { id: 'unknown-values', name: 'Unknown values rule', difficulty: 'medium', area: 'expressions', concepts: ['nulls', 'aggnulls', 'grouping'], keywords: 'null unknown missing coalesce average ignore',
    make: (t, r) => { const mode = r() < 0.5 ? 0 : 1; return { spec: () => mode === 0 ? ({
      title: `${cap(t.parent)} totals with unknown ${t.bonus}`,
      prompt: `For each ${t.parent} with ${t.children} show their name and the total of ${t.val} plus ${t.bonus} over all their ${t.children}, where an unknown (NULL) ${t.bonus} counts as 0. Order by name.`,
      reference: `SELECT p.name AS name, SUM(c.${t.val} + COALESCE(c.${t.bonus}, 0)) AS total FROM ${t.P} p JOIN ${t.C} c ON c.${t.fk} = p.id GROUP BY p.id, p.name ORDER BY p.name`,
      alt: `SELECT p.name AS name, SUM(c.${t.val}) + SUM(COALESCE(c.${t.bonus}, 0)) AS total FROM ${t.P} p JOIN ${t.C} c ON c.${t.fk} = p.id GROUP BY p.id, p.name ORDER BY p.name`,
      wrong: [`SELECT p.name AS name, SUM(c.${t.val} + c.${t.bonus}) AS total FROM ${t.P} p JOIN ${t.C} c ON c.${t.fk} = p.id GROUP BY p.id, p.name ORDER BY p.name`],
      orderBy: [0], hints: ['NULL + number is NULL.'], explanation: 'COALESCE turns the unknown into 0 before adding, so the row is not lost.' }) : ({
      title: `Average known ${t.bonus} per ${t.parent}`,
      prompt: `For each ${t.parent} with ${t.children} show their name, the average ${t.bonus} over ${t.children} where it is known (rounded to 1 decimal; NULL if none is known) and how many ${t.children} have an unknown ${t.bonus} (as unknown_n). Order by name.`,
      reference: `SELECT p.name AS name, ROUND(AVG(c.${t.bonus}), 1) AS avg_known, COUNT(*) - COUNT(c.${t.bonus}) AS unknown_n FROM ${t.P} p JOIN ${t.C} c ON c.${t.fk} = p.id GROUP BY p.id, p.name ORDER BY p.name`,
      alt: `SELECT p.name AS name, ROUND(SUM(c.${t.bonus}) * 1.0 / NULLIF(COUNT(c.${t.bonus}), 0), 1) AS avg_known, SUM(CASE WHEN c.${t.bonus} IS NULL THEN 1 ELSE 0 END) AS unknown_n FROM ${t.P} p JOIN ${t.C} c ON c.${t.fk} = p.id GROUP BY p.id, p.name ORDER BY p.name`,
      wrong: [`SELECT p.name AS name, ROUND(AVG(COALESCE(c.${t.bonus}, 0)), 1) AS avg_known, COUNT(*) - COUNT(c.${t.bonus}) AS unknown_n FROM ${t.P} p JOIN ${t.C} c ON c.${t.fk} = p.id GROUP BY p.id, p.name ORDER BY p.name`],
      orderBy: [0], hints: ['AVG and COUNT(col) skip NULLs.'], explanation: 'Aggregates ignore NULL; COUNT(*) minus COUNT(col) is the number of unknowns.' }) }; } },
  { id: 'name-surgery', name: 'Cutting names apart', difficulty: 'easy', area: 'expressions', concepts: ['strings'], keywords: 'string text substr instr name initials last first format',
    make: (t, r) => { const v = pick(r, [0, 1, 2]); return { spec: () => { const w = (s: string) => `SELECT ${s} AS name_part FROM ${t.P} ORDER BY id`; const first = `SUBSTR(name, 1, INSTR(name, ' ') - 1)`; const last = `SUBSTR(name, INSTR(name, ' ') + 1)`;
      if (v === 0) return { title: `${cap(t.parent)} surnames in capitals`, prompt: `Show each ${t.parent}'s surname (the part after the space) in upper case as name_part. Order by id.`, reference: w(`UPPER(${last})`), alt: w(`UPPER(REPLACE(name, SUBSTR(name, 1, INSTR(name, ' ')), ''))`), wrong: [w(`UPPER(SUBSTR(name, INSTR(name, ' ')))`), w(`UPPER(${first})`)], orderBy: [0], hints: ['INSTR finds the space.'], explanation: 'Take everything after the space; UPPER changes the case.' };
      if (v === 1) return { title: `${cap(t.parent)} names as "Surname, First"`, prompt: `Show each ${t.parent}'s name written as "Surname, First" (for example "Diaz, Ana") as name_part. Order by id.`, reference: w(`${last} || ', ' || ${first}`), alt: w(`TRIM(SUBSTR(name, INSTR(name, ' '))) || ', ' || TRIM(REPLACE(name, SUBSTR(name, INSTR(name, ' ')), ''))`), wrong: [w(`${first} || ', ' || ${last}`), w(`${last} || ',' || ${first}`)], orderBy: [0], hints: ['Split at the space, then join the parts in the new order.'], explanation: 'Two SUBSTRs around the space, joined with || and a comma.' };
      return { title: `${cap(t.parent)} initials`, prompt: `Show each ${t.parent}'s initials, such as "AD" for Ana Diaz, as name_part. Order by id.`, reference: w(`SUBSTR(name, 1, 1) || SUBSTR(name, INSTR(name, ' ') + 1, 1)`), alt: w(`SUBSTR(name, 1, 1) || SUBSTR(${last}, 1, 1)`), wrong: [w(`SUBSTR(name, 1, 2)`), w(`SUBSTR(name, 1, 1) || SUBSTR(name, INSTR(name, ' '), 1)`)], orderBy: [0], hints: ['The second initial follows the space.'], explanation: 'Two one-character SUBSTRs joined together.' }; } }; } },
  { id: 'first-weeks', name: 'Within N days of the start', difficulty: 'medium', area: 'expressions', concepts: ['dates', 'rangejoin', 'comparison'], keywords: 'days after within window since joined date range boundary',
    make: (t, r) => { const n = pick(r, [7, 14, 30]); return {
      shape: (d) => { const p = d.P[Math.min(2, d.P.length - 1)]; const mine = d.C.filter((c) => c[1] === p[0]); if (mine.length) mine[0][2] = addDays(p[3] as string, n); const early = d.C.find((c) => c[1] !== p[0] && c[1] !== 1); if (early) early[2] = addDays(d.P[(early[1] as number) - 1][3] as string, -3); },
      spec: () => ({
      title: `${cap(t.children)} in the first ${n} days`,
      prompt: `List the ${t.children} placed within ${n} days after the ${t.parent}'s ${t.since} date (the ${t.since} day itself and day ${n} both count; anything earlier does not). Show the ${t.parent}'s name and the ${t.child} id, ordered by name then id.`,
      reference: `SELECT p.name AS name, c.id AS id FROM ${t.P} p JOIN ${t.C} c ON c.${t.fk} = p.id WHERE julianday(c.${t.day}) - julianday(p.${t.since}) BETWEEN 0 AND ${n} ORDER BY p.name, c.id`,
      alt: `SELECT p.name AS name, c.id AS id FROM ${t.P} p, ${t.C} c WHERE c.${t.fk} = p.id AND c.${t.day} >= p.${t.since} AND c.${t.day} <= date(p.${t.since}, '+${n} days') ORDER BY p.name, c.id`,
      wrong: [`SELECT p.name AS name, c.id AS id FROM ${t.P} p JOIN ${t.C} c ON c.${t.fk} = p.id WHERE julianday(c.${t.day}) - julianday(p.${t.since}) < ${n} ORDER BY p.name, c.id`, `SELECT p.name AS name, c.id AS id FROM ${t.P} p JOIN ${t.C} c ON c.${t.fk} = p.id WHERE julianday(c.${t.day}) - julianday(p.${t.since}) <= ${n} ORDER BY p.name, c.id`],
      orderBy: [0, 1], hints: ['Subtract julianday values and compare with a range.'], explanation: 'BETWEEN 0 AND N is inclusive at both ends and excludes dates before the start.' }) }; } },
  { id: 'nth-distinct-level', name: 'Nth highest distinct value', difficulty: 'hard', area: 'patterns', concepts: ['ranking', 'partition', 'topn'], keywords: 'second third nth highest distinct dense rank level',
    make: (t, r) => { const n = pick(r, [2, 3]); return { spec: () => ({
      title: `${n === 2 ? 'Second' : 'Third'}-highest ${t.val} level per ${t.parent}`,
      prompt: `For each ${t.parent} find their ${t.children} with the ${n === 2 ? 'second' : 'third'}-highest DISTINCT ${t.val} (equal values share a level; a ${t.parent} with fewer than ${n} levels has none). Show name, ${t.child} id and ${t.val}, ordered by name then id.`,
      reference: `SELECT name, id, ${t.val} FROM (SELECT p.name AS name, c.id AS id, c.${t.val} AS ${t.val}, DENSE_RANK() OVER (PARTITION BY p.id ORDER BY c.${t.val} DESC) AS lvl FROM ${t.P} p JOIN ${t.C} c ON c.${t.fk} = p.id) WHERE lvl = ${n} ORDER BY name, id`,
      alt: `SELECT p.name AS name, c.id AS id, c.${t.val} AS ${t.val} FROM ${t.P} p JOIN ${t.C} c ON c.${t.fk} = p.id WHERE (SELECT COUNT(DISTINCT x.${t.val}) FROM ${t.C} x WHERE x.${t.fk} = c.${t.fk} AND x.${t.val} > c.${t.val}) = ${n - 1} ORDER BY p.name, c.id`,
      wrong: [`SELECT name, id, ${t.val} FROM (SELECT p.name AS name, c.id AS id, c.${t.val} AS ${t.val}, RANK() OVER (PARTITION BY p.id ORDER BY c.${t.val} DESC) AS lvl FROM ${t.P} p JOIN ${t.C} c ON c.${t.fk} = p.id) WHERE lvl = ${n} ORDER BY name, id`],
      orderBy: [0, 1], hints: ['Rank distinct levels, not rows.'], explanation: 'DENSE_RANK numbers value levels without gaps after ties.' }) }; } },
];

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
function shuffle<T>(r: Rng, xs: T[]): T[] { for (let i = xs.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [xs[i], xs[j]] = [xs[j], xs[i]]; } return xs; }

export const patternById = (id: string) => PATTERNS.find((p) => p.id === id);

/** Pattern ids matching concept words (used by the AI tool and by practice top-ups). */
export function matchPatterns(words: string[], difficulty?: Difficulty, onlyBest = false): Pattern[] {
  const toks = words.flatMap((w) => w.toLowerCase().split(/[^a-z_]+/)).filter((t) => t.length >= 3);
  const score = (p: Pattern) => toks.reduce((s, t) => s + (p.concepts.includes(t) ? 3 : 0) + (p.keywords.includes(t) ? 2 : 0) + (p.name.toLowerCase().includes(t) ? 1 : 0) + (p.area.startsWith(t.slice(0, 4)) ? 1 : 0), 0) + (difficulty && p.difficulty === difficulty ? 1 : 0);
  const ranked = [...PATTERNS].map((p) => ({ p, s: score(p) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
  return (onlyBest ? ranked.filter((x) => x.s === ranked[0].s) : ranked).map((x) => x.p);
}

export interface InstantiateOptions { pattern: string; theme?: string; seed?: number; attempts?: number }
export const patternExerciseId = (p: string, theme: string, seed: number) => `p-${p}-${theme}-${seed.toString(36)}`;
export function parsePatternId(id: string): { pattern: string; theme: string; seed: number } | null {
  const m = id.match(/^p-(.+)-(shop|library|clinic|school|streaming|fleet)-([0-9a-z]+)$/);
  return m && patternById(m[1]) ? { pattern: m[1], theme: m[2], seed: parseInt(m[3], 36) } : null;
}

/** Builds one verified instance, or null. Retries with new seeds when a check fails (bounded). */
export async function instantiate(o: InstantiateOptions, execute: Executor): Promise<Exercise | null> {
  const pat = patternById(o.pattern); if (!pat) return null;
  const base = o.seed ?? Math.floor(Math.random() * 2 ** 31);
  for (let a = 0; a < (o.attempts ?? 8); a++) {
    const seed = (base + a * 7919) >>> 0;
    const r = seeded(seed);
    const theme = THEMES.find((x) => x.id === o.theme) ?? THEMES[Math.floor(r() * THEMES.length)];
    const built = pat.make(theme, r);
    const months = pat.months ?? [0, 1, 2];
    const sets = [gen(r, theme, 5, 3, months), gen(seeded(seed ^ 0x9e3779b1), theme, 5, 4, months), gen(seeded(seed ^ 0x85ebca6b), theme, 3, 2, months)];
    sets.forEach((d) => built.shape?.(d));
    const spec = built.spec(sets[0]);
    const tables = tablesOf(theme);
    const mkData = (d: Data) => ({ [theme.P]: d.P, [theme.C]: d.C });
    const datasets: Dataset[] = [];
    let columns: string[] = []; let bad = false;
    for (let i = 0; i < sets.length; i++) {
      const out = await execute({ sql: spec.reference, setupSql: setupSql(tables, mkData(sets[i])), mode: 'readonly', sessionKey: null });
      if (out.status !== 'ok' || out.rows.length > 40) { bad = true; break; }
      if (i === 0) { columns = out.columns; if (!out.rows.length) { bad = true; break; } }
      datasets.push({ id: i === 0 ? 'sample' : `case-${i}`, label: i === 0 ? 'the sample data' : i === 1 ? 'different values, ties and repeats' : 'a smaller table', tags: [], data: mkData(sets[i]), expected: out.rows.map((row) => row.map((c) => (typeof c === 'bigint' ? Number(c) : c instanceof Uint8Array ? null : c))) });
    }
    if (bad || datasets.slice(1).every((d) => JSON.stringify(d.expected) === JSON.stringify(datasets[0].expected))) continue;
    const orderBy = spec.orderBy === null ? null : spec.orderBy.filter((i) => i < columns.length);
    const ex: Exercise = {
      id: patternExerciseId(pat.id, theme.id, seed), title: spec.title, prompt: spec.prompt, difficulty: pat.difficulty, area: pat.area, role: 'generated',
      concepts: pat.concepts, hints: spec.hints, explanation: spec.explanation,
      rules: [`Return ${columns.join(', ')}.`, ...(orderBy ? [] : ['Row order does not matter.'])],
      tables, columns, compare: { orderBy, requireColumnNames: false, tolerance: 1e-9 },
      datasets: datasets as Exercise['datasets'], reference: spec.reference, alternatives: [spec.alt], source: 'generated', verified: true, pattern: pat.id,
    };
    const alt = await evaluate(ex, spec.alt, execute);
    if (alt.verdict !== 'accepted') continue;
    let discriminates = true;
    for (const w of spec.wrong) { if ((await evaluate(ex, w, execute)).verdict === 'accepted') { discriminates = false; break; } }
    if (!discriminates) continue;
    return ex;
  }
  return null;
}
