import {
  AdminFormSkeleton,
  AdminPageHeaderSkeleton,
  AdminPageSkeleton,
  AdminTabsSkeleton,
} from '@/components/admin/ui/AdminSkeleton'

export default function SettingsLoading() {
  return (
    <AdminPageSkeleton label="settings">
      <AdminPageHeaderSkeleton />
      <AdminTabsSkeleton tabs={6} />
      <AdminFormSkeleton />
    </AdminPageSkeleton>
  )
}
