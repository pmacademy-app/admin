import {
  AdminPageHeaderSkeleton,
  AdminPageSkeleton,
  AdminTableRowsSkeleton,
  AdminTabsSkeleton,
  AdminToolbarSkeleton,
} from '@/components/admin/ui/AdminSkeleton'

export default function ModerationLoading() {
  return (
    <AdminPageSkeleton label="reviews">
      <AdminPageHeaderSkeleton />
      <AdminTabsSkeleton />
      <AdminToolbarSkeleton filters={3} />
      <AdminTableRowsSkeleton />
    </AdminPageSkeleton>
  )
}
