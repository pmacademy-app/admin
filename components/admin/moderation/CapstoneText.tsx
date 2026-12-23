'use client'

import * as React from 'react'
import { marked, type MarkedToken, type Token, type Tokens } from 'marked'
import { AdminTableScroller } from '@/components/admin/ui/AdminTableScroller'

/** Deeper lists and quotes would push the text out of the drawer. */
const MAX_DEPTH = 8
/**
 * The parser's time grows with the square of the marks in one paragraph: 2,000 open ones take about
 * half a second, a text full of them half a minute.
 */
const MAX_WORK = 2000 ** 2

const SAFE_PROTOCOLS = ['http:', 'https:', 'mailto:']
const NAMED_CHARACTERS: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' }

/** `&lt;` and `&#39;` as the characters they stand for, like a browser shows them. */
const decode = (text: string) =>
  text.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, decimal?: string, hex?: string, name?: string) => {
    if (name) return NAMED_CHARACTERS[name] ?? all
    const code = decimal ? parseInt(decimal, 10) : parseInt(hex ?? '', 16)
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all
  })

/** The address when it is safe to open. `null` for a script, a file or a page of this console. */
function safeAddress(href: string): string | null {
  try {
    const url = new URL(href)
    return SAFE_PROTOCOLS.includes(url.protocol) ? url.href : null
  } catch {
    return null
  }
}

/**
 * The level of each heading. The title of the drawer is an h2, so the first one is an h3, and a
 * level is never skipped, whatever the learner started with.
 */
function headingLevels(tokens: Token[]): Map<Token, 3 | 4 | 5 | 6> {
  const headings: Tokens.Heading[] = []
  marked.walkTokens(tokens, (token) => {
    if (token.type === 'heading') headings.push(token as Tokens.Heading)
  })
  const depths = [...new Set(headings.map(({ depth }) => depth))].sort()
  const levels = new Map<Token, 3 | 4 | 5 | 6>()
  let previous = 2
  for (const heading of headings) {
    previous = Math.min(depths.indexOf(heading.depth) + 3, previous + 1, 6)
    levels.set(heading, previous as 3 | 4 | 5 | 6)
  }
  return levels
}

const ALIGN_CLASS = { left: 'text-left', center: 'text-center', right: 'text-right' }
const HEADING_CLASS = {
  3: 'pt-2 text-base font-semibold',
  4: 'pt-1 text-sm font-semibold',
  5: 'text-sm font-medium',
  6: 'text-sm font-medium',
}

function toElements(text: string): React.ReactNode {
  const tokens = marked.lexer(text)
  const levels = headingLevels(tokens)

  const all = (children: Token[] | undefined, depth: number): React.ReactNode =>
    children?.map((child, index) => <React.Fragment key={index}>{toElement(child as MarkedToken, depth)}</React.Fragment>)

  const row = (cells: Tokens.TableCell[], Cell: 'th' | 'td', depth: number) => (
    <tr>
      {cells.map((cell, index) => (
        <Cell
          key={index}
          scope={Cell === 'th' ? 'col' : undefined}
          className={`border border-admin-border px-2.5 py-1.5 align-top ${ALIGN_CLASS[cell.align ?? 'left']}`}
        >
          {all(cell.tokens, depth)}
        </Cell>
      ))}
    </tr>
  )

  function toElement(token: MarkedToken, depth: number): React.ReactNode {
    if (depth > MAX_DEPTH) return <span className="whitespace-pre-wrap">{token.raw}</span>
    const inside = (children: Token[] | undefined) => all(children, depth + 1)

    switch (token.type) {
      case 'space':
      case 'def':
        return null
      case 'paragraph':
        return <p>{all(token.tokens, depth)}</p>
      case 'text':
        return token.tokens ? all(token.tokens, depth) : decode(token.text)
      case 'heading': {
        const level = levels.get(token) ?? 6
        const Heading = `h${level}` as const
        return <Heading className={HEADING_CLASS[level]}>{all(token.tokens, depth)}</Heading>
      }
      case 'strong':
        return <strong className="font-semibold">{inside(token.tokens)}</strong>
      case 'em':
        return <em>{inside(token.tokens)}</em>
      case 'del':
        return <del>{inside(token.tokens)}</del>
      case 'br':
        return <br />
      case 'hr':
        return <hr className="border-admin-border" />
      case 'blockquote':
        return (
          <blockquote className="space-y-3 border-l-2 border-admin-border pl-3 text-admin-fg-muted">
            {inside(token.tokens)}
          </blockquote>
        )
      case 'list': {
        const List = token.ordered ? 'ol' : 'ul'
        return (
          <List
            start={token.ordered && token.start !== '' ? token.start : undefined}
            className={`space-y-1 pl-5 ${token.ordered ? 'list-decimal' : 'list-disc'}`}
          >
            {token.items.map((item, index) => (
              <li key={index} className="space-y-1">
                {inside(item.tokens)}
              </li>
            ))}
          </List>
        )
      }
      case 'checkbox':
        return (
          <input
            type="checkbox"
            checked={token.checked}
            readOnly
            disabled
            aria-label={token.checked ? 'Done' : 'Not done'}
            className="mr-1.5 align-middle"
          />
        )
      case 'table':
        return (
          <AdminTableScroller label="Table in the text">
            {/* Whole words, so a wide table scrolls by itself and does not squeeze its columns. */}
            <table className="border-collapse text-xs [overflow-wrap:normal]">
              <thead className="bg-admin-surface-raised">{row(token.header, 'th', depth)}</thead>
              <tbody>
                {token.rows.map((cells, index) => (
                  <React.Fragment key={index}>{row(cells, 'td', depth)}</React.Fragment>
                ))}
              </tbody>
            </table>
          </AdminTableScroller>
        )
      case 'code':
        return (
          <pre className="whitespace-pre-wrap rounded-md border border-admin-border bg-admin-surface-raised p-3 font-mono text-xs">
            <code>{token.text}</code>
          </pre>
        )
      case 'codespan':
        return <code className="rounded bg-admin-surface-raised px-1 font-mono text-[0.9em]">{token.text}</code>
      case 'link': {
        const href = decode(token.href)
        const address = safeAddress(href)
        if (!address) return <>{inside(token.tokens)} ({href})</>
        return (
          <a
            href={address}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-admin-accent underline underline-offset-2"
          >
            {inside(token.tokens)}
            <span className="sr-only">, opens in a new tab</span>
          </a>
        )
      }
      case 'image': {
        // Loading it would tell its server that an admin reads this. A data address is the picture itself.
        const name = decode(token.text) || (token.href.startsWith('data:') ? '' : decode(token.href))
        return name ? `[Image: ${name}]` : '[Image]'
      }
      case 'html':
        return token.block ? <p className="whitespace-pre-wrap">{token.text.trim()}</p> : token.text
      case 'escape':
        return token.text
      default:
        return <span className="whitespace-pre-wrap">{token.raw}</span>
    }
  }

  return all(tokens, 0)
}

function isTooMuch(text: string): boolean {
  const marks = text.split(/\n\s*\n/).map((paragraph) => paragraph.match(/[*_~]+|\]\(/g)?.length ?? 0)
  return marks.reduce((work, count) => work + count ** 2, 0) > MAX_WORK
}

/**
 * A capstone as its learner formatted it. The learner site gives the same text to `marked` with its
 * defaults, so both read alike, but here every line break stays. The text is not to be trusted: only the elements above are made from
 * it, and never HTML.
 */
export function CapstoneText({ text }: { text: string }) {
  const content = React.useMemo(() => {
    try {
      if (!isTooMuch(text)) return toElements(text)
    } catch {
      // Nested too deep for the parser.
    }
    return text && <p className="whitespace-pre-wrap">{text}</p>
  }, [text])

  return (
    // Markdown joins lines that have no empty line between them. Most capstones rely on single ones.
    <div className="max-w-prose space-y-3 whitespace-pre-line text-sm leading-relaxed text-admin-fg [overflow-wrap:anywhere]">
      {content}
    </div>
  )
}
