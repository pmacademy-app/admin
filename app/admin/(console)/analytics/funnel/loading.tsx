import {
  AdminKpiRowSkeleton,
  AdminPageHeaderSkeleton,
  AdminPageSkeleton,
  AdminSectionSkeleton,
} from '@/components/admin/ui/AdminSkeleton'

export default function ActivationFunnelLoading() {
  return (
    <AdminPageSkeleton label="the activation funnel">
      <AdminPageHeaderSkeleton />
      <AdminKpiRowSkeleton />
      <AdminSectionSkeleton rows={6} />
      <AdminSectionSkeleton rows={6} />
    </AdminPageSkeleton>
  )
}
