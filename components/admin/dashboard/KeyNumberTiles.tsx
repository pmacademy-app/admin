import React from 'react'
import { Award, BookOpen, GraduationCap, Sprout, UserCheck, UserPlus, Users, Zap } from 'lucide-react'
import { AdminKpiCard } from '@/components/admin/ui/AdminKpiCard'
import type { AdminDashboardKpis } from '@/lib/admin/types'

/** `null` means there was nothing to compare with. No change is shown as 0%, not left out. */
function trend(value: number | null) {
  return value === null ? null : { value: `${value > 0 ? '+' : ''}${value}%`, positive: value >= 0 }
}

export function StartedLearnersTile({
  value,
  change,
  unavailable,
}: {
  value: number | null
  change: number | null
  unavailable?: string | false
}) {
  return (
    <AdminKpiCard
      title="Started learning"
      value={value}
      unavailable={unavailable}
      subtitle="Completed at least one lesson, all time"
      icon={Sprout}
      trend={trend(change)}
    />
  )
}

/** The eight numbers the dashboard and the analytics overview share. */
export function KeyNumberTiles({
  kpis,
  window,
  read,
  started,
}: {
  kpis: AdminDashboardKpis
  /** The period in words, e.g. "last 30 days". */
  window: string
  /** Turns a number that could not be read into null. */
  read: (value: number) => number | null
  /** The "Started learning" tile, which the dashboard loads on its own. */
  started: React.ReactNode
}) {
  const finishedCourse = read(kpis.courseCompletionPct)

  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
      <AdminKpiCard
        title="All users"
        value={read(kpis.totalUsers)}
        subtitle="Signed up since launch"
        icon={Users}
        trend={trend(kpis.trends.totalUsers)}
      />
      <AdminKpiCard
        title="New sign-ups"
        value={read(kpis.newUsers)}
        subtitle={`Signed up, ${window}`}
        icon={UserPlus}
        trend={trend(kpis.trends.newUsers)}
      />
      <AdminKpiCard
        title="Active learners"
        value={read(kpis.activeLearners)}
        subtitle={`Earned XP, ${window}`}
        icon={UserCheck}
        trend={trend(kpis.trends.activeLearners)}
      />
      {started}
      <AdminKpiCard
        title="Lessons completed"
        value={read(kpis.lessonsCompleted)}
        subtitle={`By all learners, ${window}`}
        icon={BookOpen}
        trend={trend(kpis.trends.lessonsCompleted)}
      />
      <AdminKpiCard
        title="XP earned"
        value={read(kpis.xpEarned)}
        subtitle={`By all learners, ${window}`}
        icon={Zap}
        trend={trend(kpis.trends.xpEarned)}
      />
      <AdminKpiCard
        title="Certificates issued"
        value={read(kpis.certificatesIssued)}
        subtitle={`Test certificates left out, ${window}`}
        icon={Award}
        trend={trend(kpis.trends.certificatesIssued)}
      />
      <AdminKpiCard
        title="Finished the course"
        value={finishedCourse === null ? null : `${finishedCourse}%`}
        subtitle="Of everyone who signed up, all time"
        icon={GraduationCap}
        trend={trend(kpis.trends.courseCompletionPct)}
      />
    </div>
  )
}
