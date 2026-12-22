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
      <AdminTabsSkeleton tabs={4} />
      <AdminFormSkeleton />
      <AdminFormSkeleton rows={3} />
    </AdminPageSkeleton>
  )
}
