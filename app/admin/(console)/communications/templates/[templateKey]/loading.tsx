import {
  AdminPageHeaderSkeleton,
  AdminPageSkeleton,
  AdminSectionSkeleton,
} from '@/components/admin/ui/AdminSkeleton'

export default function TemplateEditorLoading() {
  return (
    <AdminPageSkeleton label="the email template">
      <AdminPageHeaderSkeleton actions />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1fr_280px]">
        <AdminSectionSkeleton chart />
        <AdminSectionSkeleton />
      </div>
    </AdminPageSkeleton>
  )
}
