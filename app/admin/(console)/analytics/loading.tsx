import {
  AdminKpiRowSkeleton,
  AdminPageHeaderSkeleton,
  AdminPageSkeleton,
  AdminSectionSkeleton,
  AdminTabsSkeleton,
} from '@/components/admin/ui/AdminSkeleton'

export default function AnalyticsLoading() {
  return (
    <AdminPageSkeleton label="analytics">
      <AdminPageHeaderSkeleton />
      <AdminTabsSkeleton tabs={6} />
      <AdminKpiRowSkeleton />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <AdminSectionSkeleton chart />
        <AdminSectionSkeleton chart />
      </div>
    </AdminPageSkeleton>
  )
}
