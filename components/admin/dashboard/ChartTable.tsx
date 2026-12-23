import React from 'react'

/** The numbers behind a chart, for anyone who cannot read the drawing or wants the exact values. */
export function ChartTable({
  label,
  columns,
  rows,
}: {
  /** Names the table, e.g. "Learners per day". */
  label: string
  /** The first column heads each row. */
  columns: readonly string[]
  rows: ReadonlyArray<readonly string[]>
}) {
  return (
    <details>
      <summary className="w-fit cursor-pointer rounded-sm text-xs font-medium text-admin-fg-muted transition-colors hover:text-admin-fg">
        Show the numbers<span className="sr-only">: {label}</span>
      </summary>
      <div
        role="region"
        aria-label={label}
        tabIndex={0}
        className="focus-inset relative mt-2 max-h-64 overflow-auto rounded-lg border border-admin-border"
      >
        <table className="w-full text-xs">
          <caption className="sr-only">{label}</caption>
          <thead className="sticky top-0 bg-admin-surface-raised text-admin-fg-muted">
            <tr>
              {columns.map((column, index) => (
                <th key={column} scope="col" className={index === 0 ? 'px-3 py-2 text-left font-medium' : 'px-3 py-2 text-right font-medium'}>
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-admin-border tabular-nums text-admin-fg">
            {rows.map(([heading, ...cells]) => (
              <tr key={heading}>
                <th scope="row" className="px-3 py-1.5 text-left font-normal">
                  {heading}
                </th>
                {cells.map((cell, index) => (
                  <td key={index} className="px-3 py-1.5 text-right">
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  )
}
