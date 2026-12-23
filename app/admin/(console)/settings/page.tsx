import { SettingsWorkspace } from '@/components/admin/settings/SettingsWorkspace'
import { SettingsService } from '@/lib/admin/settings-service'
import { pageMetadata } from '@/lib/admin/navigation'

export const revalidate = 0
export const metadata = pageMetadata('/admin/settings')

export default async function AdminSettingsPage() {
  const { data, failedSections } = await SettingsService.getAdminWorkspaceSettings()
  return <SettingsWorkspace data={data} failedSections={failedSections} />
}
