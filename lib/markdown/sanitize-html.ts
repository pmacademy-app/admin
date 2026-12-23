import sanitize from 'sanitize-html'

/**
 * Sanitizes HTML produced by `marked` before it goes into dangerouslySetInnerHTML.
 *
 * Runs on the server and in the browser with the same result, and needs no DOM. Do not swap
 * it for a sanitizer that loads jsdom: Next keeps jsdom outside the bundle and require()s it
 * at runtime, and newer jsdom versions pull in ESM-only packages that Vercel's runtime
 * refuses to require. That took down every signed-in lesson page on 2026-12-22, while the
 * build, the tests and the prerendered public lessons all stayed green.
 *
 * Input includes learner-written capstones, so this is an allow-list: anything not named here
 * is dropped. No `style`, no `id`, no forms, no SVG or MathML.
 */
const OPTIONS: sanitize.IOptions = {
  allowedTags: [
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'div', 'span', 'br', 'hr', 'blockquote', 'pre', 'code',
    'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'a', 'img', 'figure', 'figcaption', 'details', 'summary',
    'strong', 'b', 'em', 'i', 'u', 's', 'del', 'ins', 'mark', 'small', 'sub', 'sup', 'kbd', 'samp',
    'var', 'abbr', 'cite', 'q', 'time',
    'table', 'caption', 'colgroup', 'col', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
    'input',
  ],
  allowedAttributes: {
    '*': ['class', 'title', 'lang', 'dir', 'role', 'aria-*'],
    a: ['href'],
    img: ['src', 'alt', 'width', 'height', 'loading'],
    ol: ['start', 'reversed', 'type'],
    li: ['value'],
    th: ['align', 'colspan', 'rowspan', 'scope'],
    td: ['align', 'colspan', 'rowspan'],
    col: ['span'],
    colgroup: ['span'],
    details: ['open'],
    time: ['datetime'],
    // Markdown task lists only ("- [x] done"); see exclusiveFilter.
    input: ['type', 'checked', 'disabled'],
  },
  allowedSchemes: ['http', 'https', 'mailto', 'tel'],
  exclusiveFilter: (frame) =>
    frame.tag === 'input' && !(frame.attribs.type === 'checkbox' && 'disabled' in frame.attribs),
}

export function sanitizeHtml(html: string): string {
  return sanitize(html, OPTIONS)
}
