import {
  AdminPageHeaderSkeleton,
  AdminPageSkeleton,
  AdminSectionSkeleton,
} from '@/components/admin/ui/AdminSkeleton'

export default function LessonLoading() {
  return (
    <AdminPageSkeleton label="the lesson">
      <AdminPageHeaderSkeleton actions />
      <AdminSectionSkeleton rows={3} />
      <AdminSectionSkeleton chart />
    </AdminPageSkeleton>
  )
}
