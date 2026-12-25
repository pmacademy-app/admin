import React from 'react'
import { EmailWrapper } from '../../components/EmailWrapper'
import { Button } from '../../components/Button'

export interface CampaignEmailProps {
  userName?: string | null
  heading?: string | null
  /** Plain text. A blank line starts a new paragraph. Never treated as HTML. */
  message?: string | null
  buttonLabel?: string | null
  /** https only; anything else renders no button. */
  buttonUrl?: string | null
  unsubscribeToken?: string
}

const isHttps = (url: string) => {
  try {
    return new URL(url).protocol === 'https:'
  } catch {
    return false
  }
}

export const CampaignEmail: React.FC<CampaignEmailProps> = ({ userName, heading, message, buttonLabel, buttonUrl, unsubscribeToken }) => (
  <EmailWrapper previewText={heading || undefined} unsubscribeToken={unsubscribeToken}>
    {heading ? <h2 style={{ fontSize: '20px', color: '#171A17', marginTop: 0, fontWeight: 700 }}>{heading}</h2> : null}
    <p style={{ fontSize: '14px', color: '#70685A' }}>Hi {userName || 'Learner'},</p>
    {(message ?? '')
      .split(/\r?\n\s*\r?\n/)
      .filter((paragraph) => paragraph.trim())
      .map((paragraph, index) => (
        <p key={index} style={{ fontSize: '14px', color: '#171A17', whiteSpace: 'pre-line' }}>
          {paragraph.trim()}
        </p>
      ))}
    {buttonUrl && isHttps(buttonUrl) ? <Button href={buttonUrl}>{buttonLabel || 'Open'}</Button> : null}
  </EmailWrapper>
)
