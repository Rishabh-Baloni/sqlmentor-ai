/**
 * One SQLite value. The JavaScript type records the SQLite storage class:
 * INTEGER -> bigint (lossless 64-bit), REAL -> number, TEXT -> string,
 * BLOB -> Uint8Array, NULL -> null. All five survive structured cloning.
 */
export type Cell = null | bigint | number | string | Uint8Array;

/** Rows are positional so that duplicate column names are preserved. */
export interface ResultSet {
  columns: string[];
  rows: Cell[][];
}

export type Truncation = 'rows' | 'bytes' | 'cell';

export type ErrorKind =
  | 'syntax'
  | 'runtime'
  | 'forbidden'
  | 'limit'
  | 'timeout'
  | 'cancelled'
  | 'busy'
  | 'internal';

export type ExecOutcome =
  | (ResultSet & { status: 'ok'; truncated: Truncation | null; changes: number; elapsedMs: number })
  | { status: 'error'; kind: ErrorKind; message: string; elapsedMs: number };

/** 'readonly': one SELECT-style statement. 'sandbox': scripts that may modify an in-memory copy. */
export type ExecMode = 'readonly' | 'sandbox';

export interface ExecRequest {
  sql: string;
  /** Trusted SQL that builds the database. Never contains student input. */
  setupSql: string;
  mode: ExecMode;
  /** null: fresh database, discarded afterwards. A string: reuse the database with this key. */
  sessionKey: string | null;
}

/** `freshDatabase` tells a sandbox user that earlier changes are gone. */
export type ExecReply = ExecOutcome & { freshDatabase?: boolean };

export type Executor = (request: ExecRequest) => Promise<ExecReply>;
