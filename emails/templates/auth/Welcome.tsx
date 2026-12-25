import React from 'react'
import { EmailWrapper } from '../../components/EmailWrapper'
import { Button } from '../../components/Button'
import { BRAND } from '@/lib/brand'

export interface WelcomeEmailProps {
  userName?: string
  appUrl?: string
  unsubscribeToken?: string
}

export const WelcomeEmail: React.FC<WelcomeEmailProps> = ({
  userName = 'Learner',
  appUrl = BRAND.siteUrl,
  unsubscribeToken,
}) => {
  return (
    <EmailWrapper previewText="90 lessons, 9 capstones and a portfolio, all free" unsubscribeToken={unsubscribeToken}>
      <h2 style={{ fontSize: '20px', color: '#171A17', marginTop: 0, fontWeight: 700 }}>Welcome to Prodily, {userName}!</h2>
      <p style={{ fontSize: '14px', color: '#70685A' }}>
        Your account is ready. All 90 lessons are free, from the basics of product management to strategy and execution. You can start any module, and its lessons open one at a time.
      </p>
      <p style={{ fontSize: '14px', color: '#70685A', fontWeight: 600 }}>
        How it works:
      </p>
      <ul style={{ fontSize: '14px', color: '#70685A', paddingLeft: '20px', lineHeight: 1.8 }}>
        <li>Read a lesson and take its quiz.</li>
        <li>Come back to your flashcards so you remember what you learned.</li>
        <li>Finish a module, then do its capstone: a piece of product work of your own.</li>
      </ul>
      {/* Growth R5 B12a: frame the outcome from day one. */}
      <p style={{ fontSize: '14px', color: '#70685A' }}>
        You&apos;re building a public PM portfolio you can share with recruiters.{' '}
        <a href={`${appUrl}/settings?tab=portfolio`} style={{ color: '#1F6B4E', fontWeight: 600 }}>
          Set up your portfolio
        </a>
      </p>
      <Button href={`${appUrl}/dashboard`}>Open your dashboard</Button>
    </EmailWrapper>
  )
}
