import fs from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { AUTOMATION_METADATA, DEFAULT_AUTOMATION_TOGGLES } from '@/lib/notifications/automations/service'

// The queue refuses an email whose template has no switch, and only says "switched off". An email
// that is queued from an event and missing here is therefore never sent, and nothing reports it.

describe('emails queued from events', () => {
  const source = fs.readFileSync(path.resolve(__dirname, '../notifications/events/connectors.ts'), 'utf8')
  const templates = [...new Set([...source.matchAll(/templateKey: '([^']+)'/g)].map((match) => match[1]))]

  it('finds the templates', () => {
    expect(templates).toContain('learning.capstone_reviewed')
    expect(templates.length).toBeGreaterThan(8)
  })

  it.each(templates)('%s has a switch, and it is on unless somebody turns it off', (template) => {
    expect(AUTOMATION_METADATA.map(({ key }) => key)).toContain(template)
    expect(DEFAULT_AUTOMATION_TOGGLES).toHaveProperty([template], true)
  })
})
