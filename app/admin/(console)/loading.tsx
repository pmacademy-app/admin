import {
  AdminKpiRowSkeleton,
  AdminPageHeaderSkeleton,
  AdminPageSkeleton,
  AdminSectionSkeleton,
} from '@/components/admin/ui/AdminSkeleton'

export default function AdminConsoleLoading() {
  return (
    <AdminPageSkeleton label="the page">
      <AdminPageHeaderSkeleton actions />
      <AdminSectionSkeleton rows={4} />
      <AdminKpiRowSkeleton cards={8} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <AdminSectionSkeleton chart />
        <AdminSectionSkeleton chart />
      </div>
    </AdminPageSkeleton>
  )
}
