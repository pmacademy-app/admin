import {
  AdminCardsSkeleton,
  AdminKpiRowSkeleton,
  AdminPageHeaderSkeleton,
  AdminPageSkeleton,
  AdminToolbarSkeleton,
} from '@/components/admin/ui/AdminSkeleton'

export default function BadgesLoading() {
  return (
    <AdminPageSkeleton label="badges">
      <AdminPageHeaderSkeleton />
      <AdminKpiRowSkeleton cards={3} />
      <AdminToolbarSkeleton filters={1} />
      <AdminCardsSkeleton cards={8} className="xl:grid-cols-4" />
    </AdminPageSkeleton>
  )
}
