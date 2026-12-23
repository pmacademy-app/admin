/** @vitest-environment jsdom */

import * as React from 'react'
import { marked } from 'marked'
import { afterEach, describe, expect, it } from 'vitest'
import { all, cleanup, one, render } from './helpers/dom'
import { CapstoneText } from '@/components/admin/moderation/CapstoneText'

// Learners write their capstones in Markdown. An admin reads it formatted, and nothing a learner
// types can run, load or lead anywhere by itself.

const show = (text: string) => render(<CapstoneText text={text} />)
const html = (selector: string) => one(selector).innerHTML
/** The words in reading order. A new block starts a new word, whatever stands between the tags. */
const words = (node: Element) => {
  const spaced = node.innerHTML.replace(/<\/?(p|li|ul|ol|h\d|pre|blockquote|td|th|br)\b[^>]*>/g, ' ')
  return new DOMParser().parseFromString(spaced, 'text/html').body.textContent?.replace(/\s+/g, ' ').trim()
}

afterEach(cleanup)

describe('what a learner wrote', () => {
  it('reads without the marks', async () => {
    const page = await show('## 1. Problem Statement\n\n- **Core Job:** when I *plan*\n\n> A quote with `code`')
    expect(words(page)).toBe('1. Problem Statement Core Job: when I plan A quote with code')
    expect(html('li strong')).toBe('Core Job:')
    expect(html('li em')).toBe('plan')
    expect(html('blockquote code')).toBe('code')
  })

  it('keeps a list inside a list, and where a numbered one starts', async () => {
    await show('- a\n  - b\n    - c\n- d\n\n3. three\n4. four')
    expect(words(one('ul ul ul'))).toBe('c')
    expect(all('ul')[0].children).toHaveLength(2)
    expect(one<HTMLOListElement>('ol').start).toBe(3)
  })

  it('shows a table as a table', async () => {
    await show('| Metric | Now |\n|---|---:|\n| **Reach** | 40 |')
    expect(all('thead th').map(words)).toEqual(['Metric', 'Now'])
    expect(all('tbody td').map(words)).toEqual(['Reach', '40'])
    expect(one('tbody strong').textContent).toBe('Reach')
  })

  it('keeps the lines and spaces of code', async () => {
    await show('```sql\nselect *\n  from users\n```')
    expect(one('pre').textContent).toBe('select *\n  from users')
  })

  // Learners press Enter once and expect a new line, also between the lines of a list item.
  it('keeps every line break the learner typed', async () => {
    await render(<CapstoneText text={'Problem\nToo many steps\nGoal\n\n- one\n  more on one\n- two'} />)
    const paragraph = one('p')
    expect(paragraph.textContent).toBe('Problem\nToo many steps\nGoal')
    expect(paragraph.closest('.whitespace-pre-line')).not.toBeNull()
    expect(all('li').map((item) => item.textContent)).toEqual(['one\nmore on one', 'two'])
  })

  it('leaves plain text as it is', async () => {
    const page = await show('Just text, 3 * 4 = 12, snake_case_name.\n\nSecond part.')
    expect(all('p').map(words)).toEqual(['Just text, 3 * 4 = 12, snake_case_name.', 'Second part.'])
    expect(page.querySelector('em, strong, li')).toBeNull()
  })

  it('shows nothing for no text', async () => {
    expect((await show('')).textContent).toBe('')
  })

  // The learner site gives the text to `marked` with its defaults.
  it.each([
    'one\ntwo',
    'one  \ntwo',
    '**open',
    '*open and _open',
    '`open',
    '[open](http://a.example',
    '~~open',
    '```\nopen',
    '| a | b |\n|---|',
    '#no space',
    'line\n===\nx\n---\ny',
    '1\\. not a list, \\*not\\*',
    'AT&amp;T &lt;3 &#39;x&#39; &quot;y&quot; a&nbsp;b',
    '- [x] done\n- [ ] not done',
    '***both*** and ~~gone~~',
    '- a\n\n  more\n- b',
    'https://example.com/a?b=1&c=2 and www.example.com and a@example.com',
  ])('reads like on the learner site: %j', async (text) => {
    const page = await show(text)
    page.querySelectorAll('.sr-only').forEach((hidden) => hidden.remove())
    const theirs = new DOMParser().parseFromString(marked.parse(text) as string, 'text/html').body
    expect(words(page)).toBe(words(theirs))
    const shape = (root: Element) => ['p', 'br', 'strong', 'em', 'del', 'li', 'a', 'code', 'td'].map((tag) => root.querySelectorAll(tag).length)
    expect(shape(page)).toEqual(shape(theirs))
  })
})

describe('headings', () => {
  const levels = () => all('h1, h2, h3, h4, h5, h6').map((heading) => heading.tagName)

  // The title of the drawer is the h2 above them.
  it.each([
    ['# a\n## b\n### c', ['H3', 'H4', 'H5']],
    ['## a\n#### b\n## c', ['H3', 'H4', 'H3']],
    ['#### a\n# b\n## c', ['H3', 'H3', 'H4']],
    ['# a\n## b\n### c\n#### d\n##### e\n###### f', ['H3', 'H4', 'H5', 'H6', 'H6', 'H6']],
  ])('fit under the title of the drawer: %j', async (text, expected) => {
    await show(text)
    expect(levels()).toEqual(expected)
  })
})

describe('text that means harm', () => {
  it.each(['<script>window.hacked = true</script>', 'Hello <img src=x onerror="window.hacked = true"> you', '<iframe src="https://evil.example"></iframe>'])(
    'shows HTML as text: %s',
    async (text) => {
      const page = await show(text)
      expect(page.textContent).toContain(text)
      expect(page.querySelector('script, img, iframe')).toBeNull()
      expect(window).not.toHaveProperty('hacked')
    }
  )

  it.each([
    '[Read this](javascript:alert(1))',
    '[Read this](JaVaScRiPt:alert(1))',
    '[Read this](javascript&#58;alert(1))',
    '[Read this](<java\tscript:alert(1)>)',
    '[Read this](data:text/html,<script>alert(1)</script>)',
    '[Read this](vbscript:x)',
    '[Read this](//evil.example)',
    '[Read this](/admin/users)',
  ])('makes no link of %s, and shows where it wanted to go', async (text) => {
    const page = await show(text)
    expect(page.querySelector('a')).toBeNull()
    expect(page.textContent).toMatch(/^Read this \(.+\)$/)
  })

  it('opens a normal link in a new tab, without telling where it came from', async () => {
    await show('[Notes](https://example.com/a) [Mail](mailto:a@example.com) <http://example.com>')
    const links = all<HTMLAnchorElement>('a')
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      'https://example.com/a',
      'mailto:a@example.com',
      'http://example.com/',
    ])
    for (const link of links) {
      expect(link.target).toBe('_blank')
      expect(link.rel).toBe('noopener noreferrer')
      expect(link.textContent).toContain('opens in a new tab')
    }
  })

  it('never loads an image', async () => {
    const page = await show('![My wireframe](https://evil.example/a.png) ![](https://evil.example/b.png) ![](data:image/png;base64,AAAA)')
    expect(page.querySelector('img')).toBeNull()
    expect(words(page)).toBe('[Image: My wireframe] [Image: https://evil.example/b.png] [Image]')
  })

  it('stops indenting at some point, so the text stays on the screen', async () => {
    const page = await show('> '.repeat(60) + 'deep')
    expect(all('blockquote').length).toBeLessThan(10)
    expect(page.textContent).toContain('deep')
  })

  it.each([
    ['nesting without end', '>'.repeat(5000) + ' deep'],
    ['thousands of open marks', '*a '.repeat(8000)],
  ])('shows %s as plain text, and does not hang', async (_, text) => {
    const start = performance.now()
    const page = await show(text)
    expect(page.textContent).toBe(text)
    expect(performance.now() - start).toBeLessThan(2000)
  })
})
