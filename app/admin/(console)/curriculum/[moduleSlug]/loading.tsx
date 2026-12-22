import {
  AdminKpiRowSkeleton,
  AdminPageHeaderSkeleton,
  AdminPageSkeleton,
  AdminTableRowsSkeleton,
} from '@/components/admin/ui/AdminSkeleton'

export default function ModuleLoading() {
  return (
    <AdminPageSkeleton label="the module">
      <AdminPageHeaderSkeleton actions />
      <AdminKpiRowSkeleton cards={3} className="grid-cols-1 sm:grid-cols-2 lg:grid-cols-3" />
      <AdminTableRowsSkeleton rows={10} />
    </AdminPageSkeleton>
  )
}
