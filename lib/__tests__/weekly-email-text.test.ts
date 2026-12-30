import { describe, expect, it } from 'vitest'
import { renderEmailTemplate } from '@/emails'
import { fillWeeklyText, unknownWeeklyTokens, WEEKLY_EMAIL_TEXT, WEEKLY_TEXT_FIELDS } from '@/lib/growth/weekly-email-text'
import { WEEKLY_EMAIL_KEYS } from '@/lib/growth/weekly-emails'

// The owner edits the words of the ten weekly emails. The links, posts, options and pace buttons
// are different for each learner and must come through whatever the words say.

const url = (path: string) => `https://prodily.app${path}`
const LEARNER = {
  userName: 'Asha',
  unsubscribeToken: 'tok',
  lessonTitle: 'What is a PM?',
  lessonUrl: url('/academy/foundations/what-is-a-pm'),
  doneCount: 3,
  posts: [{ title: 'Pricing 101', url: url('/blog/pricing-101') }],
  question: 'How would you cut churn?',
  options: ['Guess', 'Ask people'],
  capstoneTitle: 'Kursi',
  tagline: 'Fix seat booking.',
  estimatedHours: '6 to 8 hours',
  capstoneUrl: url('/capstones/kursi'),
  moduleTitle: 'Discovery',
  workUrl: url('/p/someone/capstones/discovery'),
  frameworkTitle: 'RICE',
  whenToUse: 'When the list is long.',
  frameworkUrl: url('/frameworks/rice'),
  entries: [{ title: 'New briefs', url: url('/capstones') }],
}
const render = (key: string, weeklyText?: object, over: object = {}) =>
  renderEmailTemplate(key, { ...LEARNER, ...over, ...(weeklyText ? { weeklyText } : {}) })

describe('the original weekly texts', () => {
  // The editor starts from these, so saving them unchanged must not change the email.
  it.each(WEEKLY_EMAIL_KEYS)('%s shows the owner what learners get', async (key) => {
    expect(unknownWeeklyTokens(key, WEEKLY_EMAIL_TEXT[key])).toEqual([])
    const filled = fillWeeklyText(key, WEEKLY_EMAIL_TEXT[key], LEARNER)
    expect(Object.keys(filled)).toEqual([...WEEKLY_TEXT_FIELDS])
    expect(await render(key, WEEKLY_EMAIL_TEXT[key])).toEqual(await render(key))
  })
})

describe('changed weekly texts', () => {
  it.each(WEEKLY_EMAIL_KEYS)('%s sends the new words and keeps every link', async (key) => {
    const before = await render(key)
    const after = await render(key, { subject: 'S {{name}}', preview: 'P', heading: 'H', body: 'first line\n\nsecond line', button: 'B' })
    expect(after.subject).toBe('S Asha')
    for (const words of ['>H</h2>', 'Hi Asha, first line', '>second line</p>', '>B</a>']) expect(after.html).toContain(words)
    const links = (html: string) => [...html.matchAll(/href="([^"]+)"/g)].map((match) => match[1])
    expect(links(after.html)).toEqual(links(before.html))
  })

  it('uses the original line when a learner has no value for a name in it', async () => {
    const text = { heading: 'Now read {{lessonTitle}}', button: 'Go' }
    const { html } = await render('lifecycle.weekly_next_lesson', text, { lessonTitle: null })
    expect(html).toContain('>Your next lesson</h2>')
    expect(html).toContain('>Go</a>')
    expect(html).not.toContain('Now read')
  })

  it('shows a value as text, never as HTML, and keeps the subject on one line', async () => {
    const out = await render(
      'lifecycle.weekly_next_lesson',
      { subject: 'Next: {{lessonTitle}}', heading: '<b>{{lessonTitle}}</b>' },
      { lessonTitle: '<script>x</script>\r\nBcc: a@b.example' }
    )
    expect(out.html).not.toMatch(/<script>|<b>/)
    expect(out.subject).not.toMatch(/[\r\n]/)
  })

  it('does not promise to keep the weekly email when the button cannot do that', async () => {
    const { html } = await render('lifecycle.weekly_keep_writing', { button: 'Keep them coming' }, { unsubscribeToken: undefined })
    expect(html).toContain('Choose in email settings')
  })

  it.each([null, 'text', [], { heading: 7, body: '  ' }])('ignores a stored value it cannot use: %j', (saved) => {
    expect(fillWeeklyText('lifecycle.weekly_digest', saved, LEARNER)).toEqual({})
  })

  it('names what an email cannot fill in', () => {
    expect(unknownWeeklyTokens('lifecycle.weekly_digest', { body: '{{ postTitle }} {{lessonTitle}} {{oops one}}' })).toEqual([
      'lessonTitle',
      'oops one',
    ])
  })
})
