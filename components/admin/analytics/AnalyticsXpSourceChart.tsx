import React from 'react'
import { Zap } from 'lucide-react'
import { EmptyPeriod } from '@/components/admin/analytics/EmptyPeriod'
import type { TabContext } from '@/components/admin/analytics/tab-data'
import { BarList, toLargest } from '@/components/admin/dashboard/BarList'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { formatNumber } from '@/lib/admin/format'
import type { AdminXpSourceDistribution } from '@/lib/admin/types'

/** Where XP comes from, largest first. One colour: the names tell the sources apart. */
export function AnalyticsXpSourceChart({
  data,
  dates,
  read,
}: { data: AdminXpSourceDistribution[]; dates: string } & Pick<TabContext, 'read'>) {
  const length = toLargest(data.map((source) => source.xp))

  return (
    <AdminSection title="Where XP comes from" description={`All XP earned, ${dates}.`} icon={Zap}>
      {data.length === 0 ? (
        <EmptyPeriod icon={Zap} none="No XP was earned in this period" unread="The XP sources could not be loaded" read={read} />
      ) : (
        <BarList
          label="XP by source"
          rows={data.map((source) => ({
            key: source.source,
            label: source.label,
            value: `${formatNumber(source.xp)} XP`,
            note: `${source.percentage}%`,
            length: length(source.xp),
          }))}
        />
      )}
    </AdminSection>
  )
}
