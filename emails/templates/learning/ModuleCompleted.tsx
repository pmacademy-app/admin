import React from 'react'
import { EmailWrapper } from '../../components/EmailWrapper'
import { Button } from '../../components/Button'
import { BRAND } from '@/lib/brand'
import { getCapstoneForModule, getCapstoneHref } from '@/config/capstones'

export interface ModuleCompletedEmailProps {
  userName?: string
  moduleName?: string
  moduleSlug?: string
  appUrl?: string
  unsubscribeToken?: string
}

export const ModuleCompletedEmail: React.FC<ModuleCompletedEmailProps> = ({
  userName = 'Learner',
  moduleName = 'Foundations of Product Management',
  moduleSlug = 'foundations',
  appUrl = BRAND.siteUrl,
  unsubscribeToken,
}) => {
  // "One capstone closer": name the module's real capstone (Growth R5 B8).
  const capstone = getCapstoneForModule(moduleSlug)
  return (
    <EmailWrapper previewText={`You finished every lesson in ${moduleName}`} unsubscribeToken={unsubscribeToken}>
      <h2 style={{ fontSize: '20px', color: '#171A17', marginTop: 0, fontWeight: 700 }}>You finished {moduleName}</h2>
      <p style={{ fontSize: '14px', color: '#70685A' }}>
        Nice work, {userName}. That was the last lesson you had left in this module.
      </p>
      <p style={{ fontSize: '14px', color: '#70685A', fontWeight: 600 }}>
        What&apos;s next?
      </p>
      <ul style={{ fontSize: '14px', color: '#70685A', paddingLeft: '20px', lineHeight: 1.8 }}>
        <li>
          <strong>{capstone ? capstone.title : 'The capstone'}</strong>: use what you learned in a piece of work of your
          own, then send it for review.
        </li>
        <li><strong>More lessons</strong>: you can carry on in another module and come back to the capstone later.</li>
      </ul>
      <Button href={`${appUrl}${getCapstoneHref(moduleSlug)}`}>Start the capstone</Button>
    </EmailWrapper>
  )
}
