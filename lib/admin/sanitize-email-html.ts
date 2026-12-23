import sanitize from 'sanitize-html'

/**
 * Sanitizes admin-pasted HTML before it is persisted as an email template.
 *
 * Admin-authored template HTML is treated as untrusted input per the Admin
 * Broadcast System security requirements: even though the admin console's own
 * preview renders it inside a fully sandboxed iframe (`sandbox=""`, blocking
 * script execution there), the SAME html is later sent as a real email, a
 * context with no sandbox. Stripping scripts/handlers/dangerous elements at
 * save time keeps the stored template safe regardless of where it is later
 * rendered (preview, test-send, or the actual recipient's inbox).
 *
 * Needs no DOM, on purpose. Do not swap it for a sanitizer that loads jsdom:
 * see lib/markdown/sanitize-html.ts for what that did to the learner site.
 *
 * This is an allow-list: anything not named here is dropped. No scripts, frames,
 * forms, meta, link, base, SVG or MathML.
 */
const OPTIONS: sanitize.IOptions = {
  allowedTags: [
    'html', 'head', 'title', 'style', 'body',
    'table', 'caption', 'colgroup', 'col', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
    'div', 'span', 'p', 'br', 'hr', 'wbr', 'center', 'blockquote', 'pre', 'address',
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'dl', 'dt', 'dd',
    'header', 'footer', 'main', 'section', 'article', 'aside', 'nav', 'figure', 'figcaption',
    'details', 'summary',
    'a', 'img', 'picture', 'source', 'map', 'area',
    'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'del', 'ins', 'mark', 'small', 'big', 'sub', 'sup', 'font',
    'code', 'kbd', 'samp', 'var', 'tt', 'abbr', 'acronym', 'cite', 'q', 'time', 'bdi', 'bdo',
  ],
  // `style` elements and attributes carry the design of an email. Their CSS is kept as written,
  // so `{{variables}}` and vendor properties survive; see exclusiveFilter for the one exception.
  allowVulnerableTags: true,
  parseStyleAttributes: false,
  allowedAttributes: {
    '*': [
      'style', 'class', 'id', 'title', 'lang', 'dir', 'role', 'hidden', 'aria-*', 'data-*',
      'align', 'valign', 'width', 'height', 'bgcolor', 'background', 'color', 'border',
    ],
    html: ['xmlns'],
    style: ['type', 'media'],
    a: ['href', 'name', 'rel'],
    area: ['href', 'alt', 'shape', 'coords'],
    map: ['name'],
    img: ['src', 'srcset', 'sizes', 'alt', 'usemap', 'hspace', 'vspace', 'loading'],
    source: ['srcset', 'sizes', 'media', 'type'],
    table: ['cellpadding', 'cellspacing', 'summary', 'rules', 'frame'],
    th: ['colspan', 'rowspan', 'scope', 'nowrap', 'abbr', 'headers'],
    td: ['colspan', 'rowspan', 'nowrap', 'headers'],
    col: ['span'],
    colgroup: ['span'],
    ol: ['start', 'type', 'reversed'],
    ul: ['type'],
    li: ['value', 'type'],
    hr: ['size', 'noshade'],
    br: ['clear'],
    font: ['face', 'size'],
    blockquote: ['cite'],
    q: ['cite'],
    time: ['datetime'],
    details: ['open'],
  },
  allowedSchemes: ['http', 'https', 'mailto', 'tel', 'sms'],
  allowedSchemesByTag: { img: ['http', 'https', 'cid', 'data'] },
  allowedSchemesAppliedToAttributes: ['href', 'src', 'background', 'cite'],
  selfClosing: ['img', 'br', 'hr', 'wbr', 'col', 'area', 'source'],
  // Dropped with everything inside them. For any other tag not allowed above, the text stays.
  nonTextTags: [
    'script', 'textarea', 'option', 'xmp', 'noscript', 'noembed', 'noframes', 'plaintext',
    'template', 'svg', 'math', 'object',
  ],
  // A stylesheet with something that looks like a tag is an attempt to smuggle markup. A plain
  // "<" is fine: `@media (width <= 600px)`.
  exclusiveFilter: (frame) => frame.tag === 'style' && /<[/\w!?]/.test(frame.text),
  textFilter: (text) => text.replace(/\u00a0/g, '&nbsp;'),
}

const LEADING_HEAD_TAGS = /^(?:\s*<(style|title)\b[^>]*>[\s\S]*?<\/\1>)+/

/**
 * Always returns a whole document, also around a fragment or nothing: the template that is
 * stored is the document that is sent. The sanitizer escapes `<` and `>` in text and in
 * attribute values, so the patterns below only ever match real tags.
 */
export function sanitizeEmailHtml(rawHtml: string): string {
  if (!rawHtml || typeof rawHtml !== 'string') return ''

  const clean = sanitize(rawHtml, OPTIONS)
  const htmlTag = clean.match(/<html\b[^>]*>/)?.[0] ?? '<html>'
  const headTag = clean.match(/<head\b[^>]*>/)?.[0] ?? '<head>'
  const bodyTag = clean.match(/<body\b[^>]*>/)?.[0] ?? '<body>'

  let head = ''
  let body = clean
    .replace(/<head\b[^>]*>([\s\S]*?)<\/head>/g, (_, content: string) => {
      head += content
      return ''
    })
    .replace(/<\/?(?:html|head|body)\b[^>]*>/g, '')

  // Gmail only reads stylesheets in the head, so those pasted above the content belong there.
  const headTags = body.match(LEADING_HEAD_TAGS)?.[0] ?? ''
  head += headTags
  body = body.slice(headTags.length)

  return `${htmlTag}${headTag}${head}</head>${bodyTag}${body}</body></html>`
}
