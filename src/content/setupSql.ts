import type { AuthoredCell, Table, TableData } from './types';

const identifier = (name: string) => `"${name.replaceAll('"', '""')}"`;

export function literal(value: AuthoredCell): string {
  if (value === null) return 'NULL';
  if (typeof value === 'string') return `'${value.replaceAll("'", "''")}'`;
  return String(value);
}

export function schemaSql(tables: Table[]): string {
  return tables
    .map((table) => {
      const columns = table.columns.map(
        (c) => `  ${identifier(c.name)} ${c.type}${c.primaryKey ? ' PRIMARY KEY' : ''}${c.notNull ? ' NOT NULL' : ''}`,
      );
      const indexes = (table.indexes ?? []).map((list, i) =>
        `\nCREATE INDEX ${identifier(`${table.name}_index_${i + 1}`)} ON ${identifier(table.name)} (${list.split(', ').map(identifier).join(', ')});`);
      return `CREATE TABLE ${identifier(table.name)} (\n${columns.join(',\n')}\n);${indexes.join('')}`;
    })
    .join('\n');
}

/** Builds a deterministic database script from trusted content. */
export function setupSql(tables: Table[], data: TableData): string {
  const inserts = tables.flatMap((table) =>
    (data[table.name] ?? []).map(
      (row) => `INSERT INTO ${identifier(table.name)} VALUES (${row.map(literal).join(', ')});`,
    ),
  );
  return [schemaSql(tables), ...inserts].join('\n');
}
