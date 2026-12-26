import { tabContext } from '@/components/admin/analytics/tab-data'
import { toDateKey } from '@/lib/admin/dashboard-aggregation'
import type { AdminAnalyticsWorkspaceData } from '@/lib/admin/types'

/** Text that starts like a formula gets a leading apostrophe: page addresses and click labels come from visitors. */
const quote = (value: string | number) => {
  const text = typeof value === 'string' && /^[=+\-@\t\r]/.test(value) ? `'${value}` : String(value)
  return `"${text.replaceAll('"', '""')}"`
}

export const toCsv = (rows: ReadonlyArray<ReadonlyArray<string | number>>) => rows.map((row) => row.map(quote).join(',')).join('\r\n')

export function downloadCsvText(name: string, content: string) {
  // The byte order mark tells Excel the file is UTF-8.
  const address = URL.createObjectURL(new Blob([`\uFEFF${content}`], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = address
  link.download = name
  link.click()
  URL.revokeObjectURL(address)
}

export const downloadCsv = (name: string, rows: Parameters<typeof toCsv>[0]) => downloadCsvText(name, toCsv(rows))

/** The overview numbers as a file a spreadsheet opens, one row per number with its period. */
export function keyNumbersCsv(data: AdminAnalyticsWorkspaceData): { name: string; content: string } {
  const { kpis } = data.overview
  const { read } = tabContext(data)
  const [from, to] = [data.range.start, data.range.end].map((date) => toDateKey(date, data.range.timeZone))
  const period = `${from} to ${to}`
  const rows: Array<[string, number, string]> = [
    ['All users', kpis.totalUsers, 'Since launch'],
    ['New sign-ups', kpis.newUsers, period],
    ['Active learners', kpis.activeLearners, period],
    ['Started learning', kpis.startedLearners, 'Since launch'],
    ['Lessons completed', kpis.lessonsCompleted, period],
    ['XP earned', kpis.xpEarned, period],
    ['Certificates issued', kpis.certificatesIssued, period],
    ['Finished the course (%)', kpis.courseCompletionPct, 'Since launch'],
  ]
  return {
    name: `prodily-key-numbers-${from}-to-${to}.csv`,
    content: toCsv([['Number', 'Value', 'Period'], ...rows.map(([label, value, when]) => [label, read(value) ?? 'Unavailable', when])]),
  }
}
