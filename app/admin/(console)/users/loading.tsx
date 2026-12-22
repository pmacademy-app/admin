import {
  AdminKpiRowSkeleton,
  AdminPageHeaderSkeleton,
  AdminPageSkeleton,
  AdminSkeleton,
  AdminTableRowsSkeleton,
  AdminToolbarSkeleton,
} from '@/components/admin/ui/AdminSkeleton'

export default function UsersLoading() {
  return (
    <AdminPageSkeleton label="users">
      <AdminPageHeaderSkeleton />
      <AdminKpiRowSkeleton />
      <AdminToolbarSkeleton filters={1} />
      <AdminSkeleton className="h-9 w-20 rounded-lg" />
      <AdminTableRowsSkeleton columns={6} rows={10} />
    </AdminPageSkeleton>
  )
}
