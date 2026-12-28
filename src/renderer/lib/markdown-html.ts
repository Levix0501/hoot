import { micromark } from 'micromark'
import { cjkFriendlyExtension } from 'micromark-extension-cjk-friendly'
import { gfm, gfmHtml } from 'micromark-extension-gfm'

/**
 * GitHub's Markdown as agents write it: emphasis also ends beside Chinese,
 * Japanese and Korean characters, as in `**注意：**请`, and a single tilde is
 * itself, as in `3~5`. Tags are text, and a picture is a link to it, so that
 * what an agent writes loads nothing by showing.
 */
const OPTIONS = {
  extensions: [
    gfm({ singleTilde: false }),
    cjkFriendlyExtension(),
    { disable: { null: ['htmlFlow', 'htmlText', 'labelStartImage'] } },
  ],
  htmlExtensions: [gfmHtml()],
}

/** What an agent's Markdown shows, as HTML that is safe to put in the page. */
export function markdownHtml(markdown: string): string {
  return micromark(markdown, OPTIONS)
}
