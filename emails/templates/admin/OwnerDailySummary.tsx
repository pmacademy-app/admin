import React from 'react'
import { EmailWrapper } from '../../components/EmailWrapper'
import { Button } from '../../components/Button'
import { BRAND } from '@/lib/brand'

/** `null` means the number could not be read. It is never shown as 0. */
export type SummaryNumber = number | null

export interface OwnerDailySummaryProps {
  /** Display date, already formatted by the caller. */
  date?: string
  /** Every queue may be passed; items with a count of 0 are hidden. */
  needsYou?: { label: string; count: SummaryNumber; url?: string }[]
  yesterday?: { label: string; value: SummaryNumber }[]
  problems?: { message: string; url?: string }[]
  /** Pass on Mondays only. */
  week?: { label: string; thisWeek: SummaryNumber; lastWeek: SummaryNumber }[]
  adminUrl?: string
}

const UNREADABLE = 'could not be read'
const show = (value: SummaryNumber) => value ?? UNREADABLE

function change(thisWeek: SummaryNumber, lastWeek: SummaryNumber) {
  if (thisWeek === null || lastWeek === null) return UNREADABLE
  const diff = thisWeek - lastWeek
  if (diff === 0) return 'no change'
  return diff > 0 ? `+${diff}` : `${diff}`
}

const heading = { fontSize: '15px', color: '#171A17', margin: '24px 0 8px 0', fontWeight: 700 }
const line = { fontSize: '14px', color: '#171A17', margin: '0 0 6px 0' }
const link = { color: '#1F6B4E', fontWeight: 600 }

export const OwnerDailySummaryEmail: React.FC<OwnerDailySummaryProps> = ({
  date,
  needsYou = [],
  yesterday = [],
  problems = [],
  week = [],
  adminUrl,
}) => {
  const waiting = needsYou.filter((item) => item.count !== 0)
  const title = `${BRAND.company} daily summary`

  return (
    // isCriticalAuth hides the preferences and unsubscribe links: this is internal mail.
    <EmailWrapper previewText={title} isCriticalAuth>
      <h2 style={{ fontSize: '20px', color: '#171A17', marginTop: 0, fontWeight: 700 }}>{title}</h2>
      {date ? <p style={{ ...line, color: '#70685A' }}>{date}</p> : null}

      <h3 style={heading}>Needs you</h3>
      {waiting.length === 0 ? (
        <p style={line}>Nothing is waiting for you</p>
      ) : (
        waiting.map((item) => (
          <p key={item.label} style={line}>
            {item.label}: <strong>{show(item.count)}</strong>
            {item.url ? (
              <>
                {' '}
                <a href={item.url} style={link}>
                  Open
                </a>
              </>
            ) : null}
          </p>
        ))
      )}

      {yesterday.length > 0 ? (
        <>
          <h3 style={heading}>Yesterday</h3>
          {yesterday.map((item) => (
            <p key={item.label} style={line}>
              {item.label}: <strong>{show(item.value)}</strong>
            </p>
          ))}
        </>
      ) : null}

      {problems.length > 0 ? (
        <>
          <h3 style={heading}>Problems</h3>
          {problems.map((item) => (
            <p key={item.message} style={line}>
              {item.message}
              {item.url ? (
                <>
                  {' '}
                  <a href={item.url} style={link}>
                    Open
                  </a>
                </>
              ) : null}
            </p>
          ))}
        </>
      ) : null}

      {week.length > 0 ? (
        <>
          <h3 style={heading}>Week in numbers</h3>
          {week.map((item) => (
            <p key={item.label} style={line}>
              {item.label}: <strong>{show(item.thisWeek)}</strong> in the last 7 days, {show(item.lastWeek)} in the 7 before, change:{' '}
              {change(item.thisWeek, item.lastWeek)}
            </p>
          ))}
        </>
      ) : null}

      {adminUrl ? <Button href={adminUrl}>Open admin panel</Button> : null}
    </EmailWrapper>
  )
}
