import {
  AdminPageHeaderSkeleton,
  AdminPageSkeleton,
  AdminSectionSkeleton,
} from '@/components/admin/ui/AdminSkeleton'

export default function ExperimentsLoading() {
  return (
    <AdminPageSkeleton label="experiments">
      <AdminPageHeaderSkeleton />
      <AdminSectionSkeleton rows={3} />
      <AdminSectionSkeleton rows={3} />
    </AdminPageSkeleton>
  )
}
