import React from 'react'
import { Plug } from 'lucide-react'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import type { AdminSystemIntegration } from '@/lib/admin/types'

/** Only a checked service can be called working. The others are known to be set up, no more. */
function ConnectionBadge({ configured, monitored, healthy }: AdminSystemIntegration) {
  if (!configured) return <AdminStatusBadge status="warning" label="Not configured" />
  if (!monitored) return <AdminStatusBadge status="info" label="Configured" />
  return healthy ? (
    <AdminStatusBadge status="healthy" label="Working" />
  ) : (
    <AdminStatusBadge status="unhealthy" label="Not reachable" />
  )
}

export function SystemConnections({ connections }: { connections: AdminSystemIntegration[] }) {
  return (
    <AdminSection
      title="Connections"
      icon={Plug}
      description="Services this console needs. Configured means the settings are there, not that a call was made."
    >
      <ul className="divide-y divide-admin-border">
        {connections.map((connection) => (
          <li key={connection.id} className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
            <div className="min-w-0">
              <p className="text-sm font-medium text-admin-fg">{connection.name}</p>
              <p className="text-xs leading-relaxed text-admin-fg-muted [overflow-wrap:anywhere]">
                {connection.description}
              </p>
            </div>
            <ConnectionBadge {...connection} />
          </li>
        ))}
      </ul>
    </AdminSection>
  )
}
