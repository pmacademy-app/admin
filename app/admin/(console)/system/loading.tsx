import {
  AdminCardsSkeleton,
  AdminPageHeaderSkeleton,
  AdminPageSkeleton,
  AdminSectionSkeleton,
  AdminTabsSkeleton,
} from '@/components/admin/ui/AdminSkeleton'

export default function SystemLoading() {
  return (
    <AdminPageSkeleton label="system health">
      <AdminPageHeaderSkeleton />
      <AdminTabsSkeleton tabs={4} />
      <AdminCardsSkeleton />
      <AdminSectionSkeleton rows={5} />
    </AdminPageSkeleton>
  )
}
