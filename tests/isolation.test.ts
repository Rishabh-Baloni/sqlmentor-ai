import { describe, expect, it } from 'vitest';
import { directExecutor } from './helpers';

describe('a full playground cannot break exercises', () => {
  it('frees the sandbox when an exercise needs the shared memory', async () => {
    const execute = await directExecutor({ maxHeapBytes: 8 * 1024 * 1024, timeoutMs: 10_000 });
    const sandbox = (sql: string) => execute({ sql, setupSql: 'CREATE TABLE big(v)', mode: 'sandbox', sessionKey: 'p' });
    const fill = 'INSERT INTO big WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM c LIMIT 1000) SELECT hex(zeroblob(500)) FROM c';
    let full = false;
    for (let i = 0; i < 40 && !full; i++) full = (await sandbox(fill)).status === 'error';
    expect(full).toBe(true);

    const setupSql = `CREATE TABLE t(v); INSERT INTO t WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM c LIMIT 1000) SELECT hex(zeroblob(1500)) FROM c;`;
    const exercise = await execute({ sql: 'SELECT count(*) FROM t', setupSql, mode: 'readonly', sessionKey: null });
    expect(exercise).toMatchObject({ status: 'ok', rows: [[1000n]] });
  });
});
