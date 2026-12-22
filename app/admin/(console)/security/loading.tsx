import {
  AdminPageHeaderSkeleton,
  AdminPageSkeleton,
  AdminSectionSkeleton,
} from '@/components/admin/ui/AdminSkeleton'

export default function SecurityLoading() {
  return (
    <AdminPageSkeleton label="the security summary">
      <AdminPageHeaderSkeleton />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_16rem]">
        <div className="space-y-6">
          <AdminSectionSkeleton />
          <AdminSectionSkeleton rows={6} />
        </div>
        <AdminSectionSkeleton rows={8} />
      </div>
    </AdminPageSkeleton>
  )
}
