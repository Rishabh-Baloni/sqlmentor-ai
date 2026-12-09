export interface Limits {
  /** Cooperative interrupt inside SQLite; the client watchdog adds a grace period. */
  timeoutMs: number;
  maxSqlBytes: number;
  maxRows: number;
  maxCellBytes: number;
  maxResultBytes: number;
  /** SQLite's own cap on any string, blob or row it builds. */
  maxValueBytes: number;
  /** SQLite heap cap for one worker (covers sorts, temp tables and sandbox data). */
  maxHeapBytes: number;
  maxSetupBytes: number;
}

export const DEFAULT_LIMITS: Limits = {
  timeoutMs: 3_000,
  maxSqlBytes: 20_000,
  maxRows: 1_000,
  maxCellBytes: 100_000,
  maxResultBytes: 1_000_000,
  maxValueBytes: 1_000_000,
  maxHeapBytes: 64 * 1024 * 1024,
  maxSetupBytes: 500_000,
};
