import React from 'react'
import { EmailWrapper } from '../../components/EmailWrapper'
import { Button } from '../../components/Button'
import { BRAND } from '@/lib/brand'
import { StatCard } from '../../components/StatCard'

export interface LevelUpEmailProps {
  userName?: string
  newLevel?: number
  levelTitle?: string
  totalXp?: number
  appUrl?: string
  unsubscribeToken?: string
}

export const LevelUpEmail: React.FC<LevelUpEmailProps> = ({
  userName = 'Learner',
  newLevel = 2,
  levelTitle = 'Associate Product Manager',
  totalXp = 500,
  appUrl = BRAND.siteUrl,
  unsubscribeToken,
}) => {
  return (
    <EmailWrapper previewText={`You reached level ${newLevel}: ${levelTitle}`} unsubscribeToken={unsubscribeToken}>
      <h2 style={{ fontSize: '20px', color: '#171A17', marginTop: 0, fontWeight: 700 }}>You reached level {newLevel}</h2>
      <p style={{ fontSize: '14px', color: '#70685A' }}>
        Congratulations, {userName}. You have <strong>{totalXp} XP</strong> now.
      </p>

      <StatCard label={`Level ${newLevel}`} value={levelTitle} />

      <Button href={`${appUrl}/progress`}>See my progress</Button>
    </EmailWrapper>
  )
}
