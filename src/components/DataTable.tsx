import type { AuthoredCell } from '@/content/types';

/** Input table for demos. Rows are marked by a text label as well as colour. Values render as text only. */
export default function DataTable({
  name, columns, rows, used, enabled, onToggle,
}: {
  name: string; columns: string[]; rows: AuthoredCell[][];
  /** First-column values of rows that take part in the current result. */
  used?: Set<string>;
  enabled?: Set<string>;
  onToggle?: (id: string) => void;
}) {
  return (
    <div className="min-w-0">
      <div className="mb-1 font-mono text-xs text-text2">{name}</div>
      <div className="overflow-auto rounded-lg border border-line bg-surface">
        <table className="min-w-full text-left text-[13px]">
          <thead className="bg-muted text-text2">
            <tr>
              {onToggle && <th className="w-8 px-2 py-1" aria-label="include row" />}
              {columns.map((c) => <th key={c} className="px-2.5 py-1 font-medium">{c}</th>)}
              {used && <th className="px-2 py-1 font-medium"><span className="sr-only">status</span></th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const id = String(row[0]);
              const on = enabled ? enabled.has(id) : true;
              const isUsed = used ? used.has(id) : false;
              return (
                <tr key={id} className={`border-t border-line ${!on ? 'opacity-40' : ''} ${used && on && isUsed ? 'bg-accent-soft' : ''}`}>
                  {onToggle && (
                    <td className="px-2 py-1">
                      <input type="checkbox" checked={on} onChange={() => onToggle(id)} aria-label={`Include ${name} row ${id}`} />
                    </td>
                  )}
                  {row.map((cell, i) => <td key={i} className={`px-2.5 py-1 ${cell === null ? 'italic text-text2' : ''}`}>{cell === null ? 'NULL' : String(cell)}</td>)}
                  {used && <td className="whitespace-nowrap px-2 py-1 text-xs text-text2">{on ? (isUsed ? '● used' : '○ not in result') : 'off'}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
