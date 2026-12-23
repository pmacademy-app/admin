import {
  AdminKpiRowSkeleton,
  AdminPageHeaderSkeleton,
  AdminPageSkeleton,
  AdminSectionSkeleton,
  AdminTabsSkeleton,
} from '@/components/admin/ui/AdminSkeleton'

export default function AdminCommunicationsLoading() {
  return (
    <AdminPageSkeleton label="communications">
      <AdminPageHeaderSkeleton />
      <AdminTabsSkeleton tabs={9} />
      <AdminKpiRowSkeleton />
      <AdminSectionSkeleton rows={6} />
    </AdminPageSkeleton>
  )
}
