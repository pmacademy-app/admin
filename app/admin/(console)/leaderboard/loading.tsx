import {
  AdminKpiRowSkeleton,
  AdminPageHeaderSkeleton,
  AdminPageSkeleton,
  AdminTableRowsSkeleton,
  AdminToolbarSkeleton,
} from '@/components/admin/ui/AdminSkeleton'

export default function LeaderboardLoading() {
  return (
    <AdminPageSkeleton label="the leaderboard">
      <AdminPageHeaderSkeleton />
      <AdminKpiRowSkeleton />
      <AdminToolbarSkeleton filters={1} />
      <AdminTableRowsSkeleton columns={6} rows={10} />
    </AdminPageSkeleton>
  )
}
