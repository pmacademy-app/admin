import React from 'react'
import { EmailWrapper } from '../../components/EmailWrapper'
import { Button } from '../../components/Button'
import { BRAND } from '@/lib/brand'

export interface VerifyEmailProps {
  userName?: string
  verificationUrl?: string
  /** Settings > Change email. Sent to the old and the new address, so the text must fit both. */
  isEmailChange?: boolean
}

export const VerifyEmail: React.FC<VerifyEmailProps> = ({
  userName = 'Learner',
  verificationUrl = `${BRAND.siteUrl}/auth/callback`,
  isEmailChange = false,
}) => {
  return (
    <EmailWrapper previewText={isEmailChange ? 'Confirm an email change on Prodily' : 'Confirm your Prodily email address'} isCriticalAuth={true}>
      <h2 style={{ fontSize: '20px', color: '#171A17', marginTop: 0, fontWeight: 700 }}>
        {isEmailChange ? 'Confirm your email change' : 'Confirm your email address'}
      </h2>
      <p style={{ fontSize: '14px', color: '#70685A' }}>
        Hi {userName},{' '}
        {isEmailChange
          ? 'we received a request to change the email address on a Prodily account to or from this one. Use the button below to confirm it.'
          : 'please confirm that this is your email address.'}
      </p>
      <Button href={verificationUrl}>{isEmailChange ? 'Confirm the change' : 'Confirm my email'}</Button>
      <p style={{ fontSize: '12px', color: '#70685A', marginTop: '20px' }}>
        {isEmailChange
          ? 'If you did not ask for this, do not use the button. If you have a Prodily account, reset your password to keep it safe.'
          : 'If you did not ask for this, you can ignore this email.'}
      </p>
    </EmailWrapper>
  )
}
