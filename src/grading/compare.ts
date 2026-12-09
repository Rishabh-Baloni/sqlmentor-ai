import type { Cell, ResultSet } from '../engine/types';

export interface CompareRules {
  /**
   * null: row order is ignored (multiset comparison).
   * Column positions: rows must follow this sort; rows that tie on these columns may come in any order.
   */
  orderBy: number[] | null;
  requireColumnNames: boolean;
  /** Largest accepted difference when either side is a REAL. */
  tolerance: number;
}

export type Mismatch =
  | { type: 'column_count'; expected: number; actual: number }
  | { type: 'column_names'; expected: string[]; actual: string[] }
  | { type: 'rows'; expectedCount: number; actualCount: number; missing: Cell[][]; extra: Cell[][] }
  | { type: 'order'; firstWrongRow: number };

const isNumeric = (value: Cell): value is number | bigint => typeof value === 'number' || typeof value === 'bigint';

/**
 * Storage classes: NULL equals only NULL. INTEGER and REAL are both numbers
 * (2 equals 2.0). Numbers never equal TEXT, and TEXT never equals BLOB.
 */
export function cellsEqual(expected: Cell, actual: Cell, tolerance: number): boolean {
  if (expected === null || actual === null) return expected === actual;
  if (isNumeric(expected) || isNumeric(actual)) {
    if (!isNumeric(expected) || !isNumeric(actual)) return false;
    if (typeof expected === 'bigint' && typeof actual === 'bigint') return expected === actual;
    // An integer-valued side against a bigint is compared exactly, so large integers never round.
    if (typeof expected === 'bigint' || typeof actual === 'bigint') {
      const real = (typeof expected === 'number' ? expected : actual) as number;
      const integer = (typeof expected === 'bigint' ? expected : actual) as bigint;
      if (Number.isSafeInteger(real)) return BigInt(real) === integer;
      const asNumber = Number(integer);
      return Number.isSafeInteger(asNumber) && Math.abs(asNumber - real) <= tolerance;
    }
    return expected === actual || Math.abs(expected - actual) <= tolerance;
  }
  if (typeof expected === 'string' || typeof actual === 'string') return expected === actual;
  return expected.length === actual.length && expected.every((byte, i) => byte === actual[i]);
}

const rowsEqual = (a: Cell[], b: Cell[], tolerance: number) =>
  a.length === b.length && a.every((cell, i) => cellsEqual(cell, b[i], tolerance));

/** Fast exact key; anything it misses is retried with tolerance-aware matching. */
const rowKey = (row: Cell[]) =>
  JSON.stringify(
    row.map((cell) => {
      if (cell === null) return ['z'];
      if (typeof cell === 'bigint') return ['n', cell.toString()];
      if (typeof cell === 'number') {
        return ['n', Number.isInteger(cell) ? BigInt(cell).toString() : String(cell)];
      }
      if (typeof cell === 'string') return ['t', cell];
      return ['b', Array.from(cell)];
    }),
  );

/** Maximum bipartite matching between expected and actual rows (correct even with tolerances). */
function unmatched(expected: Cell[][], actual: Cell[][], tolerance: number) {
  const owner = new Array<number>(actual.length).fill(-1); // actual row -> expected row
  const matched = new Array<boolean>(expected.length).fill(false);

  const byKey = new Map<string, number[]>();
  actual.forEach((row, j) => {
    const key = rowKey(row);
    const bucket = byKey.get(key);
    if (bucket) bucket.push(j);
    else byKey.set(key, [j]);
  });
  expected.forEach((row, i) => {
    const j = byKey.get(rowKey(row))?.pop();
    if (j !== undefined) {
      owner[j] = i;
      matched[i] = true;
    }
  });

  const augment = (i: number, seen: Set<number>): boolean => {
    for (let j = 0; j < actual.length; j++) {
      if (seen.has(j) || !rowsEqual(expected[i], actual[j], tolerance)) continue;
      seen.add(j);
      if (owner[j] === -1 || augment(owner[j], seen)) {
        owner[j] = i;
        return true;
      }
    }
    return false;
  };
  expected.forEach((_, i) => {
    if (!matched[i]) matched[i] = augment(i, new Set());
  });

  return {
    missing: expected.filter((_, i) => !matched[i]),
    extra: actual.filter((_, j) => owner[j] === -1),
  };
}

export function compareResults(expected: ResultSet, actual: ResultSet, rules: CompareRules): Mismatch | null {
  const { tolerance, orderBy } = rules;
  if (expected.columns.length !== actual.columns.length) {
    return { type: 'column_count', expected: expected.columns.length, actual: actual.columns.length };
  }
  // SQL identifiers are case-insensitive.
  if (
    rules.requireColumnNames &&
    expected.columns.some((name, i) => name.toLowerCase() !== actual.columns[i].toLowerCase())
  ) {
    return { type: 'column_names', expected: expected.columns, actual: actual.columns };
  }

  const { missing, extra } = unmatched(expected.rows, actual.rows, tolerance);
  if (missing.length || extra.length) {
    return { type: 'rows', expectedCount: expected.rows.length, actualCount: actual.rows.length, missing, extra };
  }
  if (!orderBy) return null;

  // Compare tie group by tie group, in the expected order.
  let start = 0;
  while (start < expected.rows.length) {
    let end = start + 1;
    while (
      end < expected.rows.length &&
      orderBy.every((c) => cellsEqual(expected.rows[start][c], expected.rows[end][c], tolerance))
    ) {
      end++;
    }
    const group = unmatched(expected.rows.slice(start, end), actual.rows.slice(start, end), tolerance);
    if (group.missing.length) return { type: 'order', firstWrongRow: start + 1 };
    start = end;
  }
  return null;
}
