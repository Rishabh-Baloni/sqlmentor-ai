import { describe, expect, it } from 'vitest';
import { SessionHost } from '../src/engine/session';
import { DEFAULT_LIMITS } from '../src/engine/limits';
import type { ExecMode, Executor, ExecReply } from '../src/engine/types';
import { directExecutor, loadSqlite } from './helpers';

const SETUP = `
  CREATE TABLE t(id INTEGER PRIMARY KEY, g TEXT, v INTEGER);
  INSERT INTO t VALUES (1,'a',10),(2,'a',10),(3,'b',NULL);`;

const runner = (execute: Executor) => (sql: string, mode: ExecMode = 'readonly') =>
  execute({ sql, setupSql: SETUP, mode, sessionKey: null });
const make = async (limits = {}) => runner(await directExecutor(limits));

function rows(reply: ExecReply) {
  if (reply.status !== 'ok') throw new Error(`${reply.kind}: ${reply.message}`);
  return reply.rows;
}
const kind = (reply: ExecReply) => (reply.status === 'error' ? reply.kind : 'ok');
const ENDLESS = 'WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM c) SELECT count(*) FROM c';

describe('SQL features', () => {
  it('runs the bundled SQLite version', async () => {
    const run = await make();
    expect(rows(await run('SELECT sqlite_version()'))).toEqual([['3.54.1']]);
  });

  const cases: [string, string, number][] = [
    ['filtering and sorting', 'SELECT * FROM t WHERE v > 5 ORDER BY id DESC LIMIT 1 OFFSET 1', 1],
    ['DISTINCT', 'SELECT DISTINCT g FROM t', 2],
    ['NULL handling and CASE', "SELECT CASE WHEN v IS NULL THEN 'none' ELSE 'some' END FROM t", 3],
    ['GROUP BY and HAVING', 'SELECT g, SUM(v) FROM t GROUP BY g HAVING COUNT(*) > 1', 1],
    ['inner join', 'SELECT * FROM t a JOIN t b ON a.g = b.g', 5],
    ['left join', 'SELECT * FROM t a LEFT JOIN t b ON b.id = a.id + 1', 3],
    ['right join', 'SELECT * FROM t a RIGHT JOIN t b ON a.id = b.id + 1', 3],
    ['full join', 'SELECT * FROM t a FULL OUTER JOIN t b ON a.id = b.id + 1', 4],
    ['cross join', 'SELECT * FROM t a CROSS JOIN t b', 9],
    ['correlated subquery and EXISTS', 'SELECT * FROM t a WHERE EXISTS (SELECT 1 FROM t b WHERE b.g = a.g AND b.id <> a.id)', 2],
    ['CTE', 'WITH x AS (SELECT g FROM t) SELECT * FROM x', 3],
    ['recursive CTE', 'WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM c WHERE x < 4) SELECT * FROM c', 4],
    ['set operations', 'SELECT g FROM t UNION SELECT g FROM t INTERSECT SELECT g FROM t EXCEPT SELECT \'b\'', 1],
    ['window functions', 'SELECT ROW_NUMBER() OVER w, RANK() OVER w, DENSE_RANK() OVER w, LEAD(v) OVER w, LAG(v) OVER w, FIRST_VALUE(v) OVER w, LAST_VALUE(v) OVER w FROM t WINDOW w AS (PARTITION BY g ORDER BY v)', 3],
    ['window frames', 'SELECT AVG(v) OVER (ORDER BY id ROWS BETWEEN 1 PRECEDING AND CURRENT ROW) FROM t', 3],
    ['leading line comment', '-- note\nSELECT * FROM t', 3],
    ['leading block comment and trailing semicolon', '/* note */ SELECT * FROM t; -- done', 3],
    ['semicolon inside a string', "SELECT 'a;b' -- ;", 1],
    ['VALUES', 'VALUES (1), (2)', 2],
  ];
  it.each(cases)('%s', async (_, sql, count) => {
    const run = await make();
    expect(rows(await run(sql))).toHaveLength(count);
  });
});

describe('result representation', () => {
  it('keeps duplicate column names and positions', async () => {
    const run = await make();
    expect(await run('SELECT 1 AS x, 2 AS x')).toMatchObject({ columns: ['x', 'x'], rows: [[1n, 2n]] });
  });

  it('maps every storage class without losing precision', async () => {
    const run = await make();
    const sql = "SELECT 9007199254740993, -9223372036854775808, 2.0, -0.5, '', NULL, 0, x'00ff', 'Zoë 東京 🚀', 'a' || char(0) || 'b'";
    expect(rows(await run(sql))[0]).toEqual([
      9007199254740993n, -9223372036854775808n, 2, -0.5, '', null, 0n, new Uint8Array([0, 255]), 'Zoë 東京 🚀', 'a\0b',
    ]);
  });

  it('keeps column names for empty results', async () => {
    const run = await make();
    expect(await run('SELECT id, v FROM t WHERE 0')).toMatchObject({ columns: ['id', 'v'], rows: [] });
  });

  it('survives structured cloning, as between worker and page', async () => {
    const run = await make();
    const reply = await run("SELECT 9223372036854775807, x'01'");
    expect(structuredClone(reply)).toEqual(reply);
  });
});

describe('errors', () => {
  it.each([
    ['SELEC 1', 'syntax'],
    ['SELECT (', 'syntax'],
    ['', 'syntax'],
    ['-- nothing', 'syntax'],
    ['SELECT * FROM missing', 'runtime'],
    ['SELECT nope FROM t', 'runtime'],
    ['SELECT "nope" FROM t', 'runtime'],
    ['SELECT abs(-9223372036854775808)', 'runtime'],
  ])('%j is a %s error', async (sql, expected) => {
    const run = await make();
    expect(kind(await run(sql))).toBe(expected);
  });
});

describe('read-only exercise mode', () => {
  it.each([
    'DELETE FROM t',
    'UPDATE t SET v = 0',
    "INSERT INTO t VALUES (9,'z',1)",
    'DROP TABLE t',
    'ALTER TABLE t ADD c',
    'CREATE TABLE u(a)',
    'CREATE TEMP TABLE u(a)',
    'CREATE VIEW w AS SELECT 1',
    'WITH x AS (SELECT 1) DELETE FROM t',
    "WITH x AS (SELECT 1) INSERT INTO t SELECT 9,'z',1 RETURNING *",
    'PRAGMA table_info(t)',
    'PRAGMA hard_heap_limit = 0',
    "SELECT * FROM pragma_table_info('t')",
    "ATTACH ':memory:' AS other",
    'DETACH main',
    'VACUUM',
    "VACUUM INTO 'copy.db'",
    'REINDEX',
    'ANALYZE',
    'BEGIN',
    'COMMIT',
    'SAVEPOINT s',
    'SELECT 1; DELETE FROM t',
    'SELECT 1; SELECT 2',
    "SELECT load_extension('x')",
  ])('refuses %j', async (sql) => {
    const run = await make();
    expect(['forbidden', 'runtime']).toContain(kind(await run(sql)));
  });

  it('does not run the first statement of a refused script', async () => {
    const execute = await directExecutor();
    const session = (sql: string, mode: ExecMode) => execute({ sql, setupSql: SETUP, mode, sessionKey: 'k' });
    await session('SELECT 1', 'readonly');
    expect(kind(await session('DELETE FROM t; SELECT 1', 'readonly'))).toBe('forbidden');
    expect(rows(await session('SELECT count(*) FROM t', 'readonly'))).toEqual([[3n]]);
  });
});

describe('sandbox mode and isolation', () => {
  it('allows changes and transactions, keeps them per session key, and reset restores the data', async () => {
    const execute = await directExecutor();
    const run = (sql: string, sessionKey: string) => execute({ sql, setupSql: SETUP, mode: 'sandbox', sessionKey });
    expect(await run('DELETE FROM t WHERE id = 1', 'one')).toMatchObject({ changes: 1, freshDatabase: true });
    expect(rows(await run('BEGIN; DELETE FROM t; ROLLBACK; SELECT count(*) FROM t', 'one'))).toEqual([[2n]]);
    expect(rows(await run('BEGIN; DELETE FROM t WHERE id = 2; COMMIT; SELECT count(*) FROM t', 'one'))).toEqual([[1n]]);
    expect(rows(await run('SELECT count(*) FROM t', 'two'))).toEqual([[3n]]);
  });

  it.each(["ATTACH ':memory:' AS other", "VACUUM INTO 'copy.db'", 'PRAGMA hard_heap_limit = 0', 'PRAGMA writable_schema = 1'])(
    'still refuses %j',
    async (sql) => {
      const run = await make();
      expect(['forbidden', 'runtime']).toContain(kind(await run(sql, 'sandbox')));
    },
  );

  it('gives every request without a key a clean database', async () => {
    const run = await make();
    await run('DROP TABLE t', 'sandbox');
    expect(rows(await run('SELECT count(*) FROM t'))).toEqual([[3n]]);
  });

  it('reports a broken dataset as an internal error, not a student mistake', async () => {
    const execute = await directExecutor();
    expect(kind(await execute({ sql: 'SELECT 1', setupSql: 'CREATE oops', mode: 'readonly', sessionKey: null }))).toBe('internal');
  });
});

describe('resource limits', () => {
  it('interrupts an endless query at the time limit, then still works', async () => {
    const run = await make({ timeoutMs: 200 });
    const started = performance.now();
    expect(kind(await run(ENDLESS))).toBe('timeout');
    expect(performance.now() - started).toBeLessThan(2000);
    expect(rows(await run('SELECT 1'))).toEqual([[1n]]);
  });

  it('stops collecting at the row limit without rewriting the query', async () => {
    const run = await make({ maxRows: 5 });
    const reply = await run('WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM c) SELECT x FROM c');
    expect(reply).toMatchObject({ status: 'ok', truncated: 'rows' });
    expect(rows(reply)).toHaveLength(5);
    expect(await run('SELECT 1 UNION ALL SELECT 2')).toMatchObject({ truncated: null });
  });

  it('limits cell size, payload size, value size and query length', async () => {
    const run = await make({ maxCellBytes: 100, maxResultBytes: 1000, maxValueBytes: 10_000, maxSqlBytes: 500 });
    expect(await run('SELECT hex(zeroblob(200))')).toMatchObject({ truncated: 'cell' });
    expect(await run('WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM c LIMIT 100) SELECT hex(zeroblob(40)) FROM c')).toMatchObject({ truncated: 'bytes' });
    expect(kind(await run('SELECT zeroblob(1000000)'))).toBe('limit');
    expect(kind(await run(`SELECT '${'x'.repeat(600)}'`))).toBe('limit');
  });

  it('caps memory and keeps working afterwards', async () => {
    const run = await make({ maxHeapBytes: 8 * 1024 * 1024, timeoutMs: 10_000 });
    const hungry = 'WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM c LIMIT 200000) SELECT hex(zeroblob(400)) || x AS v FROM c ORDER BY v DESC';
    expect(kind(await run(hungry))).toBe('limit');
    expect(rows(await run('SELECT 1'))).toEqual([[1n]]);
  });

  it('does not grow WASM memory across repeated runs', async () => {
    const sqlite3 = await loadSqlite();
    const host = new SessionHost(sqlite3, DEFAULT_LIMITS);
    const once = () => host.execute({ sql: 'SELECT * FROM t', setupSql: SETUP, mode: 'readonly', sessionKey: null });
    for (let i = 0; i < 50; i++) once();
    const before = sqlite3.wasm.heap8().byteLength;
    for (let i = 0; i < 2000; i++) once();
    expect(sqlite3.wasm.heap8().byteLength).toBe(before);
  });
});
