import { micromark, type Options } from 'micromark'
import { cjkFriendlyExtension } from 'micromark-extension-cjk-friendly'
import { gfm, gfmHtml } from 'micromark-extension-gfm'

type HtmlExtension = NonNullable<Options['htmlExtensions']>[number]
/** What writes the HTML that a token starts with. */
type Handle = NonNullable<NonNullable<HtmlExtension['enter']>['paragraph']>

const GFM_HTML = gfmHtml()
/** Those of what Markdown has only at GitHub, by their names, which the types of `micromark` leave out. */
const { table: startTable } = GFM_HTML.enter as Record<string, Handle>

/** Has a table carry the Markdown it is written in, as `data-markdown`. */
const TABLE_START: Record<string, Handle> = {
  table(token) {
    const start = `<table data-markdown="${this.encode(this.sliceSerialize(token))}">`
    return startTable!.call({ ...this, tag: () => this.tag(start) }, token)
  },
}

/**
 * GitHub's Markdown as agents write it: emphasis also ends beside Chinese,
 * Japanese and Korean characters, as in `**注意：**请`, and a single tilde is
 * itself, as in `3~5`. Tags are text.
 */
const OPTIONS: Options = {
  // Where a link leads, and what a picture is of, `Prose` looks at itself: a file has no protocol that is allowed.
  allowDangerousProtocol: true,
  extensions: [
    gfm({ singleTilde: false }),
    cjkFriendlyExtension(),
    { disable: { null: ['htmlFlow', 'htmlText'] } },
  ],
  htmlExtensions: [GFM_HTML, { enter: TABLE_START }],
}

/** The kinds of callouts GitHub's Markdown has, which a quote says it is one of by a line such as `[!NOTE]`. */
export const CALLOUTS = ['note', 'tip', 'important', 'warning', 'caution'] as const

export type CalloutKind = (typeof CALLOUTS)[number]

/** The start of a quote that says so, with the end of its first paragraph where that says nothing else. */
const CALLOUT = new RegExp(
  String.raw`<blockquote>\n<p>\[!(${CALLOUTS.join('|')})\](?:\s|<br />)*(</p>)?`,
  'gi',
)

/**
 * What an agent's Markdown shows, as HTML for `Prose` to read, not for a
 * page: it has pictures from anywhere, and links to anything. A callout is a
 * quote with its kind as `data-callout`.
 */
export function markdownHtml(markdown: string): string {
  return micromark(markdown, OPTIONS).replace(
    CALLOUT,
    (_, kind: string, end = '<p>') =>
      `<blockquote data-callout="${kind.toLowerCase()}">\n${end === '<p>' ? end : ''}`,
  )
}
