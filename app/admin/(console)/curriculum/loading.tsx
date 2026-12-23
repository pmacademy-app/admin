import {
  AdminCardsSkeleton,
  AdminKpiRowSkeleton,
  AdminPageHeaderSkeleton,
  AdminPageSkeleton,
  AdminToolbarSkeleton,
} from '@/components/admin/ui/AdminSkeleton'

export default function CurriculumLoading() {
  return (
    <AdminPageSkeleton label="the curriculum">
      <AdminPageHeaderSkeleton />
      <AdminKpiRowSkeleton cards={5} className="lg:grid-cols-5" />
      <AdminToolbarSkeleton filters={1} />
      <AdminCardsSkeleton cards={9} className="sm:grid-cols-1 md:grid-cols-2 lg:grid-cols-2 xl:grid-cols-3" />
    </AdminPageSkeleton>
  )
}
