import { AdminCardsSkeleton, AdminPageSkeleton, AdminSectionSkeleton, AdminSkeleton } from '@/components/admin/ui/AdminSkeleton'

/** Under the tabs while the health checks run. */
export function SystemHealthSkeleton() {
  return (
    <AdminPageSkeleton label="system health">
      <AdminSkeleton className="h-20 rounded-xl" />
      <AdminCardsSkeleton />
      <AdminSectionSkeleton rows={7} />
    </AdminPageSkeleton>
  )
}
