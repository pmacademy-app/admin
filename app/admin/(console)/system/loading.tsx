import {
  AdminPageHeaderSkeleton,
  AdminPageSkeleton,
  AdminSectionSkeleton,
  AdminTabsSkeleton,
} from '@/components/admin/ui/AdminSkeleton'

export default function SystemLoading() {
  return (
    <AdminPageSkeleton label="the system page">
      <AdminPageHeaderSkeleton />
      <AdminTabsSkeleton tabs={4} />
      <AdminSectionSkeleton rows={7} />
    </AdminPageSkeleton>
  )
}
