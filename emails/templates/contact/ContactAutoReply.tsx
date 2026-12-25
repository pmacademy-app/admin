import React from 'react'
import { EmailWrapper } from '../../components/EmailWrapper'

/**
 * Reply to the public contact form. Takes no props on purpose: repeating anything the visitor
 * typed would let a stranger use the form to mail their own words to someone else.
 */
export const ContactAutoReply: React.FC = () => (
  <EmailWrapper previewText="We got your message" isCriticalAuth>
    <h2 style={{ fontSize: '20px', color: '#171A17', marginTop: 0, fontWeight: 700 }}>We got your message</h2>
    <p style={{ fontSize: '14px', color: '#70685A' }}>Hi, thank you for writing to us. A person reads every message.</p>
    <p style={{ fontSize: '14px', color: '#70685A' }}>If you did not send us a message, you can ignore this email.</p>
  </EmailWrapper>
)
