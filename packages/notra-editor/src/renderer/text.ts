import type { JSONContent } from "@tiptap/core"

/** HTML that only holds comments (`<!-- … -->`), which is not displayed. */
const COMMENTS = /^\s*(?:<!--[\s\S]*?-->\s*)+$/

/** The tags of inline HTML, which are left out of its text: the text of `<kbd>K</kbd>` is `K`. */
const TAGS = /<[^>]*>/g

/** Inline nodes, apart from nodes with marks. */
const INLINE_TYPES = new Set(["text", "hardBreak", "rawInline"])

/** Returns the text of the text nodes of a node, such as the code of a code block. */
export function getTextContent(node: JSONContent): string {
  return typeof node.text === "string" ? node.text : (node.content ?? []).map(getTextContent).join("")
}

/**
 * Whether a source block holds nothing to display: front matter, link
 * reference definitions and HTML comments, which Markdown renderers do not
 * display either.
 */
export function isHiddenRawBlock(kind: string, source: string): boolean {
  return kind === "frontmatter" || kind === "definition" || (kind === "html" && COMMENTS.test(source))
}

/** Whether inline source holds nothing to display: HTML comments. */
export function isHiddenRawInline(kind: string, source: string): boolean {
  return kind === "html" && COMMENTS.test(source)
}

/** The text of inline source: HTML without its tags, other source as it is. */
function getRawInlineText(node: JSONContent): string {
  const kind = String(node.attrs?.kind ?? "html")
  const source = String(node.attrs?.source ?? "")
  if (isHiddenRawInline(kind, source)) {
    return ""
  }
  return kind === "html" ? source.replace(TAGS, "") : source
}

/** Whether `nodes` are the inline content of a text block. */
function isInlineContent(nodes: JSONContent[]): boolean {
  return nodes.some((node) => INLINE_TYPES.has(node.type ?? "") || node.marks !== undefined)
}

/** Returns the text of inline content, with `lineBreak` for line breaks. */
export function getInlineText(nodes: JSONContent[] = [], lineBreak = "\n"): string {
  return nodes
    .map((node) => {
      switch (node.type) {
        case "text":
          return node.text ?? ""
        case "hardBreak":
          return lineBreak
        case "rawInline":
          return getRawInlineText(node)
        default:
          return getInlineText(node.content, lineBreak)
      }
    })
    .join("")
}

export interface GetTextOptions {
  /**
   * The text between two blocks.
   * @default "\n\n"
   */
  blockSeparator?: string
}

/**
 * Returns the text of a document, for example for excerpts, search indexes or
 * reading times. Blocks are separated by `blockSeparator`. Front matter, link
 * reference definitions and HTML comments are left out, and inline HTML is
 * reduced to its text.
 *
 * @example
 * const excerpt = getText(post.content, { blockSeparator: " " }).slice(0, 160)
 */
export function getText(content: JSONContent | null | undefined, options: GetTextOptions = {}): string {
  const separator = options.blockSeparator ?? "\n\n"

  const getBlockText = (node: JSONContent): string => {
    switch (node.type) {
      case "codeBlock":
        return getTextContent(node)
      case "rawBlock": {
        const source = getTextContent(node)
        return isHiddenRawBlock(String(node.attrs?.kind ?? "html"), source) ? "" : source
      }
    }
    const children = node.content ?? []
    if (isInlineContent(children)) {
      return getInlineText(children)
    }
    return children.map(getBlockText).filter(Boolean).join(separator)
  }

  return content ? getBlockText(content) : ""
}
