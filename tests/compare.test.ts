import { describe, expect, it } from 'vitest';
import type { Cell } from '../src/engine/types';
import { cellsEqual, compareResults, type CompareRules } from '../src/grading/compare';

const rules: CompareRules = { orderBy: null, requireColumnNames: false, tolerance: 1e-9 };
const set = (rows: Cell[][], columns = ['a', 'b']) => ({ columns, rows });
const compare = (expected: Cell[][], actual: Cell[][], extra: Partial<CompareRules> = {}) =>
  compareResults(set(expected), set(actual), { ...rules, ...extra });

describe('cell equality', () => {
  it('keeps NULL, empty string and zero distinct', () => {
    expect(cellsEqual(null, null, 0)).toBe(true);
    for (const other of ['', 0, 0n] as Cell[]) expect(cellsEqual(null, other, 0)).toBe(false);
    expect(cellsEqual(0, '', 0)).toBe(false);
  });

  it('treats INTEGER and REAL as numbers but never as text', () => {
    expect(cellsEqual(2, 2n, 0)).toBe(true);
    expect(cellsEqual(2n, 2.0, 0)).toBe(true);
    expect(cellsEqual(1n, '1', 0)).toBe(false);
    expect(cellsEqual(3n, 3.5, 1e-9)).toBe(false);
  });

  it('never rounds large integers', () => {
    expect(cellsEqual(9007199254740993n, 9007199254740992n, 0)).toBe(false);
    expect(cellsEqual(9007199254740993n, 9007199254740992, 1)).toBe(false);
    expect(cellsEqual(9223372036854775807n, 9223372036854775807n, 0)).toBe(true);
    expect(cellsEqual(-9223372036854775808n, -9223372036854775808n, 0)).toBe(true);
  });

  it('applies the tolerance to reals, including negatives', () => {
    expect(cellsEqual(0.3, 0.1 + 0.2, 1e-9)).toBe(true);
    expect(cellsEqual(-1.5, -1.5000001, 1e-9)).toBe(false);
  });

  it('compares text exactly (including Unicode) and blobs byte by byte', () => {
    expect(cellsEqual('Zoë 東京 🚀', 'Zoë 東京 🚀', 0)).toBe(true);
    expect(cellsEqual('a', 'A', 0)).toBe(false);
    expect(cellsEqual(new Uint8Array([0, 255]), new Uint8Array([0, 255]), 0)).toBe(true);
    expect(cellsEqual(new Uint8Array([0]), new Uint8Array([1]), 0)).toBe(false);
    expect(cellsEqual(new Uint8Array([97]), 'a', 0)).toBe(false);
  });
});

describe('result comparison', () => {
  it('ignores row order by default but counts duplicates', () => {
    expect(compare([[1, 'x'], [2, 'y']], [[2, 'y'], [1, 'x']])).toBeNull();
    expect(compare([[1, 'x'], [1, 'x'], [2, 'y']], [[1, 'x'], [2, 'y'], [2, 'y']])).toMatchObject({
      type: 'rows',
      missing: [[1, 'x']],
      extra: [[2, 'y']],
    });
  });

  it('reports missing and additional rows', () => {
    expect(compare([[1, 1]], [])).toMatchObject({ type: 'rows', expectedCount: 1, actualCount: 0 });
    expect(compare([[1, 1]], [[1, 1], [1, 1]])).toMatchObject({ type: 'rows', extra: [[1, 1]] });
    expect(compare([], [])).toBeNull();
    expect(compare([], [[1, 1]])).toMatchObject({ type: 'rows' });
  });

  it('checks order only when required, allowing ties to swap', () => {
    const expected: Cell[][] = [[2, 'a'], [1, 'b'], [1, 'c']];
    expect(compare(expected, [[2, 'a'], [1, 'c'], [1, 'b']], { orderBy: [0] })).toBeNull();
    expect(compare(expected, [[1, 'b'], [2, 'a'], [1, 'c']], { orderBy: [0] })).toEqual({ type: 'order', firstWrongRow: 1 });
    expect(compare(expected, [[2, 'a'], [1, 'c'], [1, 'b']], { orderBy: [0, 1] })).toMatchObject({ type: 'order' });
  });

  it('matches positionally so duplicate column names work', () => {
    const expected = { columns: ['name', 'name'], rows: [['Bob', 'Alice']] as Cell[][] };
    expect(compareResults(expected, { columns: ['name', 'name'], rows: [['Bob', 'Alice']] }, rules)).toBeNull();
    expect(compareResults(expected, { columns: ['name', 'name'], rows: [['Alice', 'Bob']] }, rules)).toMatchObject({ type: 'rows' });
  });

  it('checks column count always and names only when asked', () => {
    expect(compareResults(set([]), set([], ['a']), rules)).toMatchObject({ type: 'column_count' });
    expect(compareResults(set([]), set([], ['x', 'y']), rules)).toBeNull();
    const strict = { ...rules, requireColumnNames: true };
    expect(compareResults(set([]), set([], ['x', 'y']), strict)).toMatchObject({ type: 'column_names' });
    expect(compareResults(set([]), set([], ['A', 'B']), strict)).toBeNull();
  });

  it('finds a complete matching when tolerances overlap', () => {
    const expected = { columns: ['v'], rows: [[1.0], [1.008]] as Cell[][] };
    const actual = { columns: ['v'], rows: [[1.008], [0.995]] as Cell[][] };
    expect(compareResults(expected, actual, { ...rules, tolerance: 0.01 })).toBeNull();
  });
});
