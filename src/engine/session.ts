import type { Database, Sqlite3Static } from '@sqlite.org/sqlite-wasm';
import type { Limits } from './limits';
import type { Cell, ErrorKind, ExecMode, ExecOutcome, Truncation } from './types';

const SCHEMA_PRAGMAS = new Set(['table_info', 'table_xinfo', 'index_list', 'index_info', 'foreign_key_list']);
const encoder = new TextEncoder();
const decoder = new TextDecoder();

class EngineError extends Error {
  constructor(readonly kind: ErrorKind, message: string) {
    super(message);
  }
}

/** One in-memory database. Independent of workers and UI so it can be tested in Node. */
export class SqlSession {
  private readonly db: Database;

  constructor(private readonly sqlite3: Sqlite3Static, setupSql: string, private readonly limits: Limits) {
    if (encoder.encode(setupSql).length > limits.maxSetupBytes) {
      throw new EngineError('limit', 'The dataset is larger than the allowed size.');
    }
    const { capi, oo1 } = sqlite3;
    this.db = new oo1.DB(':memory:');
    try {
      this.db.exec(`PRAGMA hard_heap_limit=${Math.floor(limits.maxHeapBytes)}`);
      this.db.exec('PRAGMA foreign_keys=ON');
      if (setupSql.trim()) this.db.exec(setupSql);
    } catch (error) {
      this.db.close();
      throw error;
    }
    const pointer = this.db.pointer!;
    capi.sqlite3_limit(pointer, capi.SQLITE_LIMIT_LENGTH, limits.maxValueBytes);
    capi.sqlite3_limit(pointer, capi.SQLITE_LIMIT_SQL_LENGTH, limits.maxSqlBytes);
    capi.sqlite3_limit(pointer, capi.SQLITE_LIMIT_ATTACHED, 0);
  }

  close(): void {
    this.db.close();
  }

  run(sql: string, mode: ExecMode): ExecOutcome {
    const started = performance.now();
    const elapsed = () => performance.now() - started;
    try {
      return { status: 'ok', ...this.execute(sql, mode, started), elapsedMs: elapsed() };
    } catch (error) {
      const kind = error instanceof EngineError ? error.kind : 'internal';
      const message = error instanceof Error ? error.message : String(error);
      return { status: 'error', kind, message, elapsedMs: elapsed() };
    }
  }

  private execute(sql: string, mode: ExecMode, started: number) {
    const { capi, wasm } = this.sqlite3;
    const pointer = this.db.pointer!;
    const bytes = encoder.encode(sql);
    if (bytes.length > this.limits.maxSqlBytes) {
      throw new EngineError('limit', `The query is longer than ${this.limits.maxSqlBytes} bytes.`);
    }
    if (sql.includes('\0')) throw new EngineError('syntax', 'The query contains a NUL character.');

    let denied = false;
    capi.sqlite3_set_authorizer(
      pointer,
      (_: unknown, action: number, first: string | 0) => {
        const allowed = this.isAllowed(mode, action, first || '');
        if (!allowed) denied = true;
        return allowed ? capi.SQLITE_OK : capi.SQLITE_DENY;
      },
      0,
    );
    const deadline = started + this.limits.timeoutMs;
    capi.sqlite3_progress_handler(pointer, 1000, () => (performance.now() > deadline ? 1 : 0), 0);

    const scope = wasm.scopedAllocPush();
    const changesBefore = Number(capi.sqlite3_total_changes(pointer));
    let result: { columns: string[]; rows: Cell[][]; truncated: Truncation | null } = {
      columns: [],
      rows: [],
      truncated: null,
    };
    let statements = 0;
    try {
      let cursor = Number(wasm.scopedAllocCString(sql, false));
      const end = cursor + bytes.length;
      const statementOut = wasm.scopedAlloc(8);
      const tailOut = wasm.scopedAlloc(8);

      // SQLite itself finds statement boundaries, so comments and quoted semicolons are safe.
      while (cursor < end) {
        const rc = capi.sqlite3_prepare_v3(pointer, cursor, -1, 0, statementOut, tailOut);
        if (rc !== capi.SQLITE_OK) throw this.failure(rc, denied);
        const statement = Number(wasm.peekPtr(statementOut));
        cursor = Number(wasm.peekPtr(tailOut));
        if (!statement) continue; // only whitespace or comments
        try {
          statements += 1;
          if (mode === 'readonly') {
            if (statements > 1) throw new EngineError('forbidden', 'Submit exactly one statement.');
            // A query returns columns; commands such as REINDEX or BEGIN do not.
            if (!capi.sqlite3_stmt_readonly(statement) || capi.sqlite3_column_count(statement) === 0) {
              throw new EngineError('forbidden', 'This exercise is read-only.');
            }
            // Check what follows before running anything.
            this.assertNothingFollows(cursor, end, statementOut, tailOut);
          }
          const next = this.collect(statement, denied);
          if (next.columns.length > 0) result = next;
          if (next.truncated) break;
        } finally {
          capi.sqlite3_finalize(statement);
        }
      }
      if (statements === 0) throw new EngineError('syntax', 'There is no SQL statement to run.');
      return { ...result, changes: Number(capi.sqlite3_total_changes(pointer)) - changesBefore };
    } finally {
      wasm.scopedAllocPop(scope);
      capi.sqlite3_progress_handler(pointer, 0, 0, 0);
      // 0 clears the callback; the published types only describe the function form.
      capi.sqlite3_set_authorizer(pointer, 0 as unknown as () => number, 0);
    }
  }

  private assertNothingFollows(from: number, end: number, statementOut: unknown, tailOut: unknown): void {
    const { capi, wasm } = this.sqlite3;
    let cursor = from;
    while (cursor < end) {
      const rc = capi.sqlite3_prepare_v3(this.db.pointer!, cursor, -1, 0, statementOut as number, tailOut as number);
      const statement = Number(wasm.peekPtr(statementOut as number));
      if (statement) capi.sqlite3_finalize(statement);
      if (rc !== capi.SQLITE_OK || statement) throw new EngineError('forbidden', 'Submit exactly one statement.');
      cursor = Number(wasm.peekPtr(tailOut as number));
    }
  }

  private isAllowed(mode: ExecMode, action: number, first: string): boolean {
    const { capi } = this.sqlite3;
    if (mode === 'readonly') {
      return (
        action === capi.SQLITE_SELECT ||
        action === capi.SQLITE_READ ||
        action === capi.SQLITE_FUNCTION ||
        action === capi.SQLITE_RECURSIVE
      );
    }
    if (action === capi.SQLITE_ATTACH || action === capi.SQLITE_DETACH) return false;
    if (action === capi.SQLITE_PRAGMA) return SCHEMA_PRAGMAS.has(first.toLowerCase());
    return true;
  }

  /** Steps row by row and stops at the first limit; results are never built in full and cut later. */
  private collect(statement: number, denied: boolean) {
    const { capi } = this.sqlite3;
    const count = capi.sqlite3_column_count(statement);
    const columns = Array.from({ length: count }, (_, i) => capi.sqlite3_column_name(statement, i) ?? '');
    const rows: Cell[][] = [];
    let size = 0;
    let truncated: Truncation | null = null;

    for (;;) {
      const rc = capi.sqlite3_step(statement);
      if (rc === capi.SQLITE_DONE) break;
      if (rc !== capi.SQLITE_ROW) throw this.failure(rc, denied);
      if (rows.length >= this.limits.maxRows) {
        truncated = 'rows';
        break;
      }
      const row: Cell[] = [];
      for (let i = 0; i < count && !truncated; i++) {
        const type = capi.sqlite3_column_type(statement, i);
        if (type === capi.SQLITE_NULL) {
          row.push(null);
          size += 1;
        } else if (type === capi.SQLITE_INTEGER) {
          row.push(BigInt(capi.sqlite3_column_int64(statement, i)));
          size += 8;
        } else if (type === capi.SQLITE_FLOAT) {
          row.push(capi.sqlite3_column_double(statement, i));
          size += 8;
        } else {
          // Size is checked before the value is copied out of WASM memory.
          const address = Number(capi.sqlite3_column_blob(statement, i));
          const length = capi.sqlite3_column_bytes(statement, i);
          if (length > this.limits.maxCellBytes) {
            truncated = 'cell';
            break;
          }
          const copy = this.sqlite3.wasm.heap8u().slice(address, address + length);
          row.push(type === capi.SQLITE_TEXT ? decoder.decode(copy) : copy);
          size += length;
        }
      }
      if (!truncated && size > this.limits.maxResultBytes) truncated = 'bytes';
      if (truncated) break;
      rows.push(row);
    }
    return { columns, rows, truncated };
  }

  private failure(rc: number, denied: boolean): EngineError {
    const { capi } = this.sqlite3;
    const message = capi.sqlite3_errmsg(this.db.pointer!);
    const primary = rc & 0xff;
    if (denied || primary === capi.SQLITE_AUTH) {
      return new EngineError('forbidden', 'That operation is not allowed here.');
    }
    if (primary === capi.SQLITE_INTERRUPT) {
      return new EngineError('timeout', `Stopped after the ${this.limits.timeoutMs} ms time limit.`);
    }
    if (primary === capi.SQLITE_TOOBIG) return new EngineError('limit', 'A value or statement is too large.');
    if (primary === capi.SQLITE_NOMEM) return new EngineError('limit', 'The query used too much memory.');
    if (/syntax error|incomplete input|unrecognized token/i.test(message)) {
      return new EngineError('syntax', message);
    }
    return new EngineError('runtime', message);
  }
}

/** Runs one request, reusing a keyed sandbox database when asked to. */
export class SessionHost {
  private kept: { key: string; session: SqlSession } | null = null;

  constructor(private readonly sqlite3: Sqlite3Static, private readonly limits: Limits) {}

  execute(request: { sql: string; setupSql: string; mode: ExecMode; sessionKey: string | null }): ExecOutcome & {
    freshDatabase?: boolean;
  } {
    const { sql, setupSql, mode, sessionKey } = request;
    try {
      if (sessionKey === null) {
        const first = this.once(setupSql, sql, mode);
        const outOfRoom = first.status === 'error' && (first.kind === 'internal' || first.kind === 'limit');
        if (!outOfRoom || !this.kept) return first;
        // The memory cap is shared: drop the playground database and try again on its own.
        this.dropKept();
        return this.once(setupSql, sql, mode);
      }
      const freshDatabase = this.kept?.key !== sessionKey;
      if (freshDatabase) {
        this.dropKept();
        this.kept = { key: sessionKey, session: new SqlSession(this.sqlite3, setupSql, this.limits) };
      }
      return { ...this.kept!.session.run(sql, mode), freshDatabase };
    } catch (error) {
      return this.unprepared(error);
    }
  }

  private once(setupSql: string, sql: string, mode: ExecMode): ExecOutcome {
    try {
      const session = new SqlSession(this.sqlite3, setupSql, this.limits);
      try {
        return session.run(sql, mode);
      } finally {
        session.close();
      }
    } catch (error) {
      return this.unprepared(error);
    }
  }

  private dropKept(): void {
    this.kept?.session.close();
    this.kept = null;
  }

  /** Failing to build the database is our fault, not the student's. */
  private unprepared(error: unknown): ExecOutcome {
    const message = error instanceof Error ? error.message : String(error);
    return { status: 'error', kind: 'internal', message: `Could not prepare the database: ${message}`, elapsedMs: 0 };
  }
}
