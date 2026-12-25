import React from 'react'
import { EmailWrapper } from '../../components/EmailWrapper'
import { Button } from '../../components/Button'
import { BRAND } from '@/lib/brand'
import { getCapstoneHref } from '@/config/capstones'

export interface CapstoneReviewedEmailProps {
  userName?: string
  moduleName?: string
  moduleSlug?: string
  action?: 'approve' | 'reject' | 'request_changes'
  feedback?: string
  appUrl?: string
  unsubscribeToken?: string
}

export const CapstoneReviewedEmail: React.FC<CapstoneReviewedEmailProps> = ({
  userName = 'Learner',
  moduleName = 'Product Management Capstone',
  moduleSlug = 'foundations',
  action = 'approve',
  feedback,
  appUrl = BRAND.siteUrl,
  unsubscribeToken,
}) => {
  const isApproved = action === 'approve'
  const isChangesRequested = action === 'request_changes'
  const title = isApproved
    ? 'Your capstone is approved'
    : isChangesRequested
      ? 'Your capstone needs some changes'
      : 'Your capstone review is ready'

  const previewText = `Your capstone review for ${moduleName} is ready.`

  return (
    <EmailWrapper previewText={previewText} unsubscribeToken={unsubscribeToken}>
      <h2 style={{ fontSize: '20px', color: '#171A17', marginTop: 0, fontWeight: 700 }}>{title}</h2>
      <p style={{ fontSize: '14px', color: '#70685A' }}>
        Hi {userName}, we reviewed your capstone for <strong>{moduleName}</strong>.
      </p>
      {feedback && (
        <div style={{ backgroundColor: '#F9F8F6', borderLeft: '4px solid #15803D', padding: '12px 16px', margin: '16px 0', fontSize: '14px', color: '#171A17' }}>
          <p style={{ margin: 0, fontStyle: 'italic' }}>&quot;{feedback}&quot;</p>
        </div>
      )}
      <p style={{ fontSize: '14px', color: '#70685A' }}>
        {isApproved
          ? 'Congratulations! Your capstone is private, so only you can see it.'
          : 'Open the review to see your scores and notes, update your work and send it back.'}
      </p>
      <Button href={`${appUrl}${getCapstoneHref(moduleSlug)}`}>See the review</Button>
    </EmailWrapper>
  )
}
