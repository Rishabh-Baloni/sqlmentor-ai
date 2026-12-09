const CLAUSE = /\s+(?=(?:FROM|WHERE|GROUP BY|HAVING|ORDER BY|LIMIT|(?:(?:LEFT|RIGHT|INNER|FULL|CROSS)(?: OUTER)? )?JOIN|UNION(?: ALL)?)\b)/g;

/** A one-line reference is split at its main clauses; anything already laid out is left exactly as written. Used for display AND clipboard. */
export const layoutSql = (sql: string) => { const t = sql.trim(); return t.includes('\n') ? t : t.replace(CLAUSE, '\n'); };
