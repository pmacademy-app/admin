import {
  AdminKpiRowSkeleton,
  AdminPageHeaderSkeleton,
  AdminPageSkeleton,
  AdminTableRowsSkeleton,
  AdminToolbarSkeleton,
} from '@/components/admin/ui/AdminSkeleton'

export default function CertificatesLoading() {
  return (
    <AdminPageSkeleton label="certificates">
      <AdminPageHeaderSkeleton />
      <AdminKpiRowSkeleton />
      <AdminToolbarSkeleton filters={1} />
      <AdminTableRowsSkeleton />
    </AdminPageSkeleton>
  )
}
