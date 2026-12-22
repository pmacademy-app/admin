import { tabContext } from '@/components/admin/analytics/tab-data'
import { toDateKey } from '@/lib/admin/dashboard-aggregation'
import type { AdminAnalyticsWorkspaceData } from '@/lib/admin/types'

const quote = (value: string | number) => `"${String(value).replaceAll('"', '""')}"`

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
    content: [['Number', 'Value', 'Period'], ...rows.map(([label, value, when]) => [label, read(value) ?? 'Unavailable', when])]
      .map((row) => row.map(quote).join(','))
      .join('\r\n'),
  }
}
