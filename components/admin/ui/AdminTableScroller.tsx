'use client'

import * as React from 'react'

/**
 * Lets a wide table scroll sideways inside its card, and only then. A box that can scroll
 * sideways also traps a sticky header, so the header sticks to the page only while the table
 * fits. While it scrolls it can be focused and moved with the arrow keys.
 */
export function AdminTableScroller({ label, children }: { label: string; children: React.ReactNode }) {
  const ref = React.useRef<HTMLDivElement>(null)
  const [scrolls, setScrolls] = React.useState(false)

  React.useEffect(() => {
    const box = ref.current
    const table = box?.firstElementChild
    if (!box || !table || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() =>
      setScrolls(table.getBoundingClientRect().width > box.clientWidth + 1)
    )
    observer.observe(box)
    observer.observe(table)
    return () => observer.disconnect()
  }, [])

  return (
    <div
      ref={ref}
      className={scrolls ? 'focus-inset relative overflow-x-auto [&_thead]:static' : undefined}
      {...(scrolls && { tabIndex: 0, role: 'region', 'aria-label': `${label}, scrolls sideways` })}
    >
      {children}
    </div>
  )
}
