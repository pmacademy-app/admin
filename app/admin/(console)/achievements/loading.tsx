import {
  AdminCardsSkeleton,
  AdminKpiRowSkeleton,
  AdminPageHeaderSkeleton,
  AdminPageSkeleton,
} from '@/components/admin/ui/AdminSkeleton'

export default function AchievementsLoading() {
  return (
    <AdminPageSkeleton label="achievements">
      <AdminPageHeaderSkeleton />
      <AdminKpiRowSkeleton />
      <AdminCardsSkeleton cards={4} className="lg:grid-cols-2" />
    </AdminPageSkeleton>
  )
}
