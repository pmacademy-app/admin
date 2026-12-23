import Link from 'next/link'
import { AdminStandalonePage } from '@/components/admin/shell/AdminStandalonePage'
import { adminButtonClass } from '@/components/admin/ui/AdminButton'

export const metadata = { title: 'Page not found' }

export default function NotFound() {
  return (
    <AdminStandalonePage
      title="Page not found"
      description="The link may be old, or what it pointed to was deleted."
    >
      <Link href="/admin" className={adminButtonClass({ variant: 'primary' })}>
        Go to the dashboard
      </Link>
    </AdminStandalonePage>
  )
}
