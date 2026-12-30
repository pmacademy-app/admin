import { notFound } from 'next/navigation'
import { AdminTemplateEditor } from '@/components/admin/communications/AdminTemplateEditor'
import { inPlainWords } from '@/components/admin/communications/automation-copy'
import { WeeklyTextEditor } from '@/components/admin/communications/WeeklyTextEditor'
import { CommunicationsService } from '@/lib/admin/communications-service'
import { pageMetadata } from '@/lib/admin/navigation'
import { loadWeeklyTexts } from '@/lib/admin/weekly-text-service'
import { isWeeklyEmail } from '@/lib/growth/weekly-emails'

export const revalidate = 0
export const metadata = pageMetadata('/admin/communications/templates/*')

export default async function AdminTemplateEditorPage({ params }: { params: Promise<{ templateKey: string }> }) {
  const { templateKey } = await params
  const detail = await CommunicationsService.getTemplateDetail(templateKey)
  if (!detail) notFound()

  if (isWeeklyEmail(templateKey)) {
    const text = (await loadWeeklyTexts())(templateKey)
    return <WeeklyTextEditor templateKey={templateKey} detail={inPlainWords(detail)} saved={text} />
  }
  return <AdminTemplateEditor detail={inPlainWords(detail)} />
}
