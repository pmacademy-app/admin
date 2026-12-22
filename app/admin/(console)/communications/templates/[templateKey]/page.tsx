import { notFound } from 'next/navigation'
import { AdminTemplateEditor } from '@/components/admin/communications/AdminTemplateEditor'
import { inPlainWords } from '@/components/admin/communications/automation-copy'
import { CommunicationsService } from '@/lib/admin/communications-service'

export const revalidate = 0

export default async function AdminTemplateEditorPage({ params }: { params: Promise<{ templateKey: string }> }) {
  const { templateKey } = await params
  const detail = await CommunicationsService.getTemplateDetail(templateKey)
  if (!detail) notFound()

  return <AdminTemplateEditor detail={inPlainWords(detail)} />
}
