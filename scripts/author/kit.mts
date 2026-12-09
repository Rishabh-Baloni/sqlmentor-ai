/**
 * Compact authoring kit for the expanded question bank (adapted from the previous SQLMentor project's kit).
 * Result tables are never typed by hand: `npm run content:build` runs each reference on the real SQLite engine
 * and freezes the results. Every question also needs an independently written alternative that must agree and
 * (where given) wrong queries that must be REJECTED, so hidden datasets are proven to discriminate.
 * Rows: cells split by ',', rows by ';', '~' is NULL. Text values must not contain ',' or ';'.
 */
import type { AuthoredCell, Table, TableData } from '../../src/content/types';

const TYPES = { i: 'INTEGER', t: 'TEXT', r: 'REAL' } as const;

/** 'id:i! name:t score:i? price:r' -> `!` primary key, `?` nullable, otherwise NOT NULL. */
export function table(name: string, spec: string): Table {
  return {
    name,
    columns: spec.trim().split(/\s+/).map((part) => {
      const [column, type] = part.split(':');
      const primaryKey = type.endsWith('!');
      const nullable = type.endsWith('?');
      return { name: column, type: TYPES[type[0] as keyof typeof TYPES], ...(primaryKey ? { primaryKey: true } : nullable ? {} : { notNull: true }) };
    }),
  };
}

function parseRows(t: Table, text: string): AuthoredCell[][] {
  if (!text.trim()) return [];
  return text.split(';').map((line) => {
    const cells = line.split(',').map((c) => c.trim());
    if (cells.length !== t.columns.length) throw new Error(`${t.name}: bad row "${line}" (want ${t.columns.length} cells)`);
    return cells.map((c, i) => (c === '~' ? null : t.columns[i].type === 'TEXT' ? c : Number(c)));
  });
}

export interface World { name: string; tables: Table[]; datasets: { label: string; tags: string[]; data: TableData }[] }

/** One schema with three datasets: the visible sample first, then hidden edge cases. */
export function world(name: string, tables: Table[], ...datasets: [label: string, tags: string, data: Record<string, string>][]): World {
  return {
    name, tables,
    datasets: datasets.map(([label, tags, data]) => ({
      label, tags: tags.split(' '),
      data: Object.fromEntries(tables.map((t) => [t.name, parseRows(t, data[t.name] ?? '')])),
    })),
  };
}

export interface Item {
  id: string;
  role?: 'independent' | 'interview' | 'extra';
  level: 'easy' | 'medium' | 'hard';
  area: string;
  /** Space-separated concept ids (see bank.json "concepts"). */
  needs: string;
  title: string;
  ask: string;
  /** Space-separated output columns (the aliases the reference produces). */
  out: string;
  /** Output column positions that define a required order; omit when order is free. */
  order?: number[];
  rules?: string[];
  sql: string;
  /** A differently built query that must give identical results on every dataset. */
  alt: string;
  /** Plausible wrong queries; each must be rejected by the evaluator. */
  wrong?: [sql: string, mistake: string][];
  hints?: string[];
  why: string;
  /** Per-dataset note shown when that dataset fails (index 0 = sample). */
  fails?: string[];
}

export interface Authored { world: World; items: Item[] }
export const set = (w: World, items: Item[]): Authored => ({ world: w, items });
