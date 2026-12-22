import React from 'react'

/** Opens a page of numbers with the question they answer, and the answer in a sentence or two. */
export function AnalyticsLead({
  question,
  answer,
  note,
}: {
  question: string
  /** Null when the numbers it needs could not be loaded. */
  answer: string | null
  /** Which days are counted, and what they are compared with. */
  note?: string
}) {
  return (
    <div className="max-w-3xl space-y-1">
      <h2 className="text-lg font-semibold tracking-tight text-admin-fg">{question}</h2>
      <p className="text-sm leading-relaxed text-admin-fg">
        {answer ?? 'The numbers that answer this could not be loaded.'}
      </p>
      {note && <p className="text-xs leading-relaxed text-admin-fg-muted">{note}</p>}
    </div>
  )
}
