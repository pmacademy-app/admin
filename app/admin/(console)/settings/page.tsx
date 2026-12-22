import { SettingsWorkspace } from '@/components/admin/settings/SettingsWorkspace'
import { SettingsService } from '@/lib/admin/settings-service'

export const revalidate = 0

export default async function AdminSettingsPage() {
  const { data, failedSections } = await SettingsService.getAdminWorkspaceSettings()
  return <SettingsWorkspace data={data} failedSections={failedSections} />
}
