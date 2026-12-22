import {
  AdminKpiRowSkeleton,
  AdminPageHeaderSkeleton,
  AdminPageSkeleton,
  AdminTableRowsSkeleton,
  AdminToolbarSkeleton,
} from '@/components/admin/ui/AdminSkeleton'

export default function BuildersLoading() {
  return (
    <AdminPageSkeleton label="builder contributions">
      <AdminPageHeaderSkeleton />
      <AdminKpiRowSkeleton />
      <AdminToolbarSkeleton filters={3} />
      <AdminTableRowsSkeleton />
    </AdminPageSkeleton>
  )
}
