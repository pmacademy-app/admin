import React from 'react'
import Link from 'next/link'

/** Who a row belongs to. The name opens their account. */
export function PersonCell({
  userId,
  name,
  detail,
}: {
  /** Null for someone who was not signed in or has been deleted. */
  userId: string | null
  name: string
  detail?: React.ReactNode
}) {
  return (
    <div className="min-w-0 max-w-64 [overflow-wrap:anywhere]">
      {userId ? (
        <Link
          href={`/admin/users?userId=${encodeURIComponent(userId)}`}
          className="font-semibold text-admin-fg underline-offset-2 hover:underline"
        >
          {name}
        </Link>
      ) : (
        <span className="font-semibold text-admin-fg">{name}</span>
      )}
      {detail && <p className="text-xs text-admin-fg-muted">{detail}</p>}
    </div>
  )
}
