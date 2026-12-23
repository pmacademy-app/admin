import React from 'react'
import { experimentVerdict, SMALL_GROUP } from '@/components/admin/analytics/experiment-verdict'
import { AdminAlert } from '@/components/admin/ui/AdminAlert'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { formatNumber } from '@/lib/admin/format'

export interface Measure<Group> {
  label: string
  get: (group: Group) => number
  format: (value: number) => string
  hint?: string
}

/** The two groups of a running experiment: what they say so far, then every number side by side. */
export function ExperimentComparison<Group extends { n: number }>({
  title,
  icon,
  control,
  treatment,
  main,
  mainInWords,
  others,
}: {
  title: string
  icon: React.ElementType
  control: Group
  treatment: Group
  /** The number the experiment is judged by. */
  main: Measure<Group>
  /** The main number as it reads after a value, e.g. "lessons in the first 30 days". */
  mainInWords: string
  others: ReadonlyArray<Measure<Group>>
}) {
  const verdict = experimentVerdict({
    without: { n: control.n, value: main.get(control) },
    withChange: { n: treatment.n, value: main.get(treatment) },
    measure: mainInWords,
    format: main.format,
  })
  const isSmall = Math.min(control.n, treatment.n) < SMALL_GROUP
  const cell = (group: Group, measure: Measure<Group>) => (group.n === 0 ? 'No learners' : measure.format(measure.get(group)))

  return (
    <AdminSection title={`Results: ${title.toLowerCase()}`} icon={icon}>
      <div className="space-y-4">
        <AdminAlert variant={isSmall ? 'warning' : 'info'} title={verdict} />
        <table className="w-full text-xs">
          <caption className="sr-only">{title}: learners without and with the change</caption>
          <thead className="text-admin-fg-muted">
            <tr>
              <th scope="col" className="py-2 pr-3 text-left font-medium">
                Measured
              </th>
              <th scope="col" className="w-1/4 px-3 py-2 text-right font-medium">
                Without the change
              </th>
              <th scope="col" className="w-1/4 py-2 pl-3 text-right font-medium">
                With the change
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-admin-border border-t border-admin-border tabular-nums text-admin-fg">
            <tr>
              <th scope="row" className="py-2.5 pr-3 text-left font-medium">
                Learners in the group
              </th>
              <td className="px-3 py-2.5 text-right">{formatNumber(control.n)}</td>
              <td className="py-2.5 pl-3 text-right">{formatNumber(treatment.n)}</td>
            </tr>
            {[main, ...others].map((measure) => (
              <tr key={measure.label} className={measure === main ? 'font-semibold' : undefined}>
                <th scope="row" className="py-2.5 pr-3 text-left font-medium">
                  {measure.label}
                  {measure.hint && <span className="block font-normal text-admin-fg-muted">{measure.hint}</span>}
                </th>
                <td className="px-3 py-2.5 text-right">{cell(control, measure)}</td>
                <td className="py-2.5 pl-3 text-right">{cell(treatment, measure)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </AdminSection>
  )
}
