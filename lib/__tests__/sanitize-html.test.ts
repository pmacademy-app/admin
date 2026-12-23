import { marked } from 'marked'
import { describe, expect, it } from 'vitest'
import { sanitizeEmailHtml } from '@/lib/admin/sanitize-email-html'
import { sanitizeHtml } from '@/lib/markdown/sanitize-html'

/** Every payload says alert(1), so nothing of it may be left. */
const PAYLOADS: Array<[string, string]> = [
  ['script', '<script>alert(1)</script>'],
  ['event handler', '<img src="x" onerror="alert(1)">'],
  ['javascript link', '<a href="javascript:alert(1)">x</a>'],
  ['obfuscated javascript link', '<a href="java&#x09;script:alert(1)">x</a>'],
  ['data link', '<a href="data:text/html,<script>alert(1)</script>">x</a>'],
  ['svg', '<svg onload="alert(1)"><script>alert(1)</script></svg>'],
  ['mathml namespace trick', '<math><mtext><table><mglyph><style><img src=x onerror=alert(1)></style></mglyph></table></mtext></math>'],
  ['iframe', '<iframe srcdoc="<script>alert(1)</script>"></iframe>'],
  ['form', '<form action="https://evil.example/alert(1)"><input name="alert(1)"><button formaction="alert(1)">go</button></form>'],
  ['object', '<object data="alert(1)"></object><embed src="alert(1)">'],
  ['markup in a stylesheet', '<style>a{}<img src=x onerror=alert(1)></style>'],
]

describe('sanitizeHtml (Markdown)', () => {
  it.each(PAYLOADS)('removes %s payloads', (_name, payload) => {
    expect(sanitizeHtml(payload)).not.toMatch(/alert|<script|<svg|<math|<iframe|<form|<input|<button|<style|javascript:/i)
  })

  it('keeps everything the Markdown renderer produces', () => {
    const out = sanitizeHtml(
      marked.parse(
        '# T\n\n**b** _i_ ~~d~~ `c` [l](https://prodily.app "t") [r](/lessons) ![a](/x.png)\n\n3. three\n\n- [x] done\n\n> q\n\n| a |\n|:-:|\n| 1 |\n'
      ) as string
    )
    for (const part of ['<h1>', '<strong>', '<em>', '<del>', '<code>', 'href="https://prodily.app"', 'href="/lessons"', 'src="/x.png"', '<ol start="3">', 'type="checkbox"', '<blockquote>', 'align="center"']) {
      expect(out).toContain(part)
    }
  })
})

describe('sanitizeEmailHtml', () => {
  it.each(PAYLOADS)('removes %s payloads', (_name, payload) => {
    expect(sanitizeEmailHtml(payload)).not.toMatch(/alert|<script|<svg|<math|<iframe|<form|<input|<button|<object|<embed|javascript:/i)
  })

  it('drops what a mail client may read as markup inside noscript', () => {
    expect(sanitizeEmailHtml('<noscript><p title="</noscript><img src=x onerror=alert(1)>"></noscript>')).not.toMatch(/alert|<img/)
  })

  it('removes tags that change where links and requests go', () => {
    const out = sanitizeEmailHtml('<head><base href="//evil.example"><meta http-equiv="refresh" content="0;url=//evil.example"><link rel="stylesheet" href="//evil.example"></head><p>x</p>')
    expect(out).toBe('<html><head></head><body><p>x</p></body></html>')
  })

  it('keeps the design of an email', () => {
    const email =
      '<html lang="en"><head><title>T &amp; U</title><style type="text/css">@media (max-width:600px){.a > b{width:100%!important}}</style></head>' +
      '<body style="margin:0" bgcolor="#fff"><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tbody><tr>' +
      '<td align="center" valign="top" style="font-family:-apple-system, \'Segoe UI\';mso-line-height-rule:exactly"><img src="https://prodily.app/a.png" alt="" width="10" /></td>' +
      '</tr></tbody></table></body></html>'
    expect(sanitizeEmailHtml(`<!DOCTYPE html>${email}`)).toBe(email)
  })

  it('keeps variables in text, links and styles', () => {
    const body = '<p style="color: {{color}}">Hi {{userName}}</p><a href="{{appUrl}}/home?a=1&amp;b=2">Go</a><img src="{{badgeUrl}}" alt="{{badgeName}}" />'
    expect(sanitizeEmailHtml(body)).toBe(`<html><head></head><body>${body}</body></html>`)
  })

  it('makes a whole document of a fragment, with its stylesheet in the head', () => {
    expect(sanitizeEmailHtml('<style>.a{color:red}</style><p class="a">x&nbsp;y</p>')).toBe(
      '<html><head><style>.a{color:red}</style></head><body><p class="a">x&nbsp;y</p></body></html>'
    )
  })

  it('keeps a stylesheet with a comparison in a media query', () => {
    const style = '<style>@media (width <= 600px){.a{width:100%}}</style>'
    expect(sanitizeEmailHtml(`${style}<p>x</p>`)).toBe(`<html><head>${style}</head><body><p>x</p></body></html>`)
  })

  it('returns an empty document when nothing is left, so saving can be refused', () => {
    expect(sanitizeEmailHtml('<script>alert(1)</script>')).toBe('<html><head></head><body></body></html>')
    expect(sanitizeEmailHtml('')).toBe('')
  })

  it('does not change what it already cleaned', () => {
    const once = sanitizeEmailHtml('<table><tr><td>a<td>b</table><p title="a &quot;b&quot; &lt;i&gt;">5 &lt; 6 &amp;amp; é</p>')
    expect(sanitizeEmailHtml(once)).toBe(once)
  })
})
