import type { JSONContent } from "@tiptap/core"
import { createElement, Fragment, type ReactElement, type ReactNode } from "react"

import { isCalloutType } from "#extensions/callout-types.ts"
import { getVideoEmbed, PLAYER_PERMISSIONS } from "#extensions/video-embed.ts"
import { createDictionary, type NotraDictionary, type PartialNotraDictionary } from "#i18n/dictionary.ts"
import { collectHeadings, getHeadingLevel } from "./headings"
import { highlightCode, type NotraLowlight } from "./highlight"
import { getTextContent, isHiddenRawBlock, isHiddenRawInline } from "./text"
import { isAllowedLink, isAllowedMediaSource } from "./urls"

/** A mark of a text node, such as bold or a link. */
export type NotraMark = NonNullable<JSONContent["marks"]>[number]

export interface NotraRendererProps {
  /** The document, as returned by `editor.getJSON()`. */
  content: JSONContent | null | undefined
  /** Class name of the root element. */
  className?: string
  /**
   * Color theme. By default the content follows a `.dark` class or a
   * `data-theme="dark"` attribute on an ancestor element, like the editor.
   */
  theme?: "light" | "dark"
  /**
   * UI strings: the labels of callouts and source blocks. Pass a complete
   * locale (`zhCN`) or override single entries.
   */
  dictionary?: PartialNotraDictionary
  /**
   * A lowlight instance (`createLowlight(common)`) that highlights code blocks
   * like the editor. Code is not highlighted without one.
   */
  lowlight?: NotraLowlight
  /**
   * Turns the `src` stored in the document into the URL of the image to
   * display, for example a URL of a CDN.
   */
  resolveImageUrl?: (src: string) => string
  /** Turns the `src` of a video file stored in the document into the URL to play. */
  resolveVideoUrl?: (src: string) => string
  /**
   * Gives headings the ids that `getHeadings` returns, so that they can be
   * linked to (`#getting-started`).
   * @default false
   */
  headingIds?: boolean
  /**
   * Displays source blocks (front matter, HTML…), like `renderRawBlock` of the
   * editor. Return `null` or `undefined` for the default display, which shows
   * the source like the editor but leaves out front matter, link reference
   * definitions and HTML comments, and `false` to display nothing.
   */
  renderRawBlock?: (source: string, kind: string) => ReactNode
  /**
   * Renders a node differently, for example the nodes of your own extensions.
   * Called for every node except the document and text, with the rendered
   * content of the node. Return `null` or `undefined` to render the node as
   * usual.
   */
  renderNode?: (node: JSONContent, children: ReactNode) => ReactNode
  /**
   * Renders a mark differently, for example links with the router of your
   * application. Called with the content the mark applies to. Return `null` or
   * `undefined` to render the mark as usual.
   */
  renderMark?: (mark: NotraMark, children: ReactNode) => ReactNode
}

interface RenderContext {
  readonly props: NotraRendererProps
  readonly dictionary: NotraDictionary
  /** The ids of the headings, with `headingIds`. */
  readonly headingIds: ReadonlyMap<JSONContent, string> | undefined
}

type Attributes = Record<string, unknown>
type NodeRenderer = (node: JSONContent, children: ReactNode[], context: RenderContext) => ReactNode
type MarkRenderer = (attributes: Attributes, children: ReactNode[]) => ReactNode

/** The smallest width of table columns, as in the editor (`cellMinWidth` of Tiptap's table). */
const CELL_MIN_WIDTH = 25

/** Creates an element with its children as arguments, which then need no keys. */
function h(type: string, props: Attributes | null, children: ReactNode[] = []): ReactElement {
  return createElement(type, props, ...children)
}

function fragment(children: ReactNode[]): ReactElement {
  return createElement(Fragment, null, ...children)
}

/** Returns a string attribute, or `undefined` when it is empty or not a string. */
function getString(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined
}

/** Returns a size in pixels, or `undefined` when there is none. */
function getPixels(value: unknown): number | undefined {
  const pixels = Math.round(Number(value))
  return Number.isFinite(pixels) && pixels > 0 ? pixels : undefined
}

/** Returns the number of columns or rows a cell spans. */
function getSpan(value: unknown): number {
  const span = Math.trunc(Number(value))
  return Number.isFinite(span) && span > 1 ? span : 1
}

/** Returns a CSS value that stays inside of one declaration, as Tiptap checks it. */
function getStyleValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" && !/[;{}]/.test(value) ? value : undefined
}

/**
 * Returns the content of a text block with a line break where the editor
 * shows an empty line: in an empty block, and after a line break that ends a
 * block, which browsers only show with another one (ProseMirror adds it too).
 */
function withTrailingBreak(node: JSONContent, children: ReactNode[]): ReactNode[] {
  const last = node.content?.at(-1)
  const endsWithBreak = !last || last.type === "hardBreak" || (last.type === "text" && (last.text ?? "").endsWith("\n"))
  return endsWithBreak ? [...children, h("br", null)] : children
}

/** Sizes the columns of a table like the editor: columns without a width are at least 25 pixels wide. */
function renderTable(node: JSONContent, children: ReactNode[]): ReactNode {
  const columns: ReactNode[] = []
  let totalWidth = 0
  let fixedWidth = true
  for (const cell of node.content?.[0]?.content ?? []) {
    const { colspan, colwidth } = cell.attrs ?? {}
    const span = getSpan(colspan)
    for (let index = 0; index < span; index++) {
      const width = Array.isArray(colwidth) ? getPixels(colwidth[index]) : undefined
      totalWidth += width ?? CELL_MIN_WIDTH
      fixedWidth &&= width !== undefined
      const style = width ? { width: `${Math.max(width, CELL_MIN_WIDTH)}px` } : { minWidth: `${CELL_MIN_WIDTH}px` }
      columns.push(h("col", { style }))
    }
  }
  const style =
    columns.length === 0 ? undefined : fixedWidth ? { width: `${totalWidth}px` } : { minWidth: `${totalWidth}px` }
  return h("div", { className: "tableWrapper" }, [
    h("table", { style }, [h("colgroup", null, columns), h("tbody", null, children)]),
  ])
}

function renderCell(tag: "th" | "td", node: JSONContent, children: ReactNode[]): ReactNode {
  const { colspan, rowspan, align } = node.attrs ?? {}
  const colSpan = getSpan(colspan)
  const rowSpan = getSpan(rowspan)
  return h(
    tag,
    {
      colSpan: colSpan > 1 ? colSpan : undefined,
      rowSpan: rowSpan > 1 ? rowSpan : undefined,
      style: align === "left" || align === "center" || align === "right" ? { textAlign: align } : undefined,
    },
    children,
  )
}

function renderImage(node: JSONContent, _children: ReactNode[], { props }: RenderContext): ReactNode {
  const { src: stored, alt, title, width, height } = node.attrs ?? {}
  const src = typeof stored === "string" && stored !== "" ? (props.resolveImageUrl?.(stored) ?? stored) : ""
  if (!isAllowedMediaSource(src)) {
    return null
  }
  return h("img", {
    src,
    alt: typeof alt === "string" ? alt : undefined,
    title: getString(title),
    width: getPixels(width),
    height: getPixels(height),
    loading: "lazy",
    decoding: "async",
  })
}

/** Videos of YouTube, Vimeo and Bilibili play in the player of the site, video files in the player of the browser. */
function renderVideo(node: JSONContent, _children: ReactNode[], { props }: RenderContext): ReactNode {
  const stored = getString(node.attrs?.src)
  if (!stored) {
    return null
  }
  const embed = getVideoEmbed(stored)
  if (embed) {
    const player = h("iframe", {
      src: embed.url,
      title: embed.provider,
      allow: PLAYER_PERMISSIONS,
      allowFullScreen: true,
      // Players such as YouTube's need the origin of the page.
      referrerPolicy: "strict-origin-when-cross-origin",
      loading: "lazy",
    })
    return h("div", { "data-type": "video" }, [player])
  }
  const src = props.resolveVideoUrl?.(stored) ?? stored
  if (!isAllowedMediaSource(src)) {
    return null
  }
  return h("div", { "data-type": "video" }, [h("video", { src, controls: true, preload: "metadata" })])
}

function renderRawBlock(node: JSONContent, children: ReactNode[], { props, dictionary }: RenderContext): ReactNode {
  const kind = String(node.attrs?.kind ?? "html")
  const source = getTextContent(node)
  const display = props.renderRawBlock?.(source, kind)
  if (display !== null && display !== undefined) {
    return typeof display === "boolean" ? null : h("div", { className: "notra-raw-block" }, [display])
  }
  if (isHiddenRawBlock(kind, source)) {
    return null
  }
  const labels: Record<string, string> = dictionary.rawBlock
  const label = Object.hasOwn(labels, kind) ? labels[kind] : kind || dictionary.rawBlock.source
  return h("pre", { "data-type": "raw-block", "data-kind": kind, "data-label": label }, [
    h("code", null, withTrailingBreak(node, children)),
  ])
}

function renderRawInline(node: JSONContent): ReactNode {
  const kind = String(node.attrs?.kind ?? "html")
  const source = String(node.attrs?.source ?? "")
  return isHiddenRawInline(kind, source) ? null : h("span", { "data-type": "raw-inline", "data-kind": kind }, [source])
}

/**
 * The elements of the nodes, matching the elements that the editor displays,
 * which the stylesheet styles. Placeholders of images and videos are left out.
 */
const NODES: Readonly<Record<string, NodeRenderer>> = {
  paragraph: (node, children) => h("p", null, withTrailingBreak(node, children)),
  heading: (node, children, { headingIds }) =>
    h(`h${getHeadingLevel(node)}`, { id: headingIds?.get(node) }, withTrailingBreak(node, children)),
  blockquote: (_node, children) => h("blockquote", null, children),
  bulletList: (_node, children) => h("ul", null, children),
  orderedList: (node, children) => {
    const start = Math.trunc(Number(node.attrs?.start ?? 1))
    const type = node.attrs?.type
    return h(
      "ol",
      {
        start: Number.isFinite(start) && start !== 1 ? start : undefined,
        type: typeof type === "string" && /^[1aAiI]$/.test(type) ? type : undefined,
      },
      children,
    )
  },
  listItem: (_node, children) => h("li", null, children),
  taskList: (_node, children) => h("ul", { "data-type": "taskList" }, children),
  taskItem: (node, children) => {
    const checked = node.attrs?.checked === true
    return h("li", { "data-type": "taskItem", "data-checked": String(checked) }, [
      h("label", null, [h("input", { type: "checkbox", checked, disabled: true })]),
      h("div", null, children),
    ])
  },
  // A `<details>` element, which opens and closes without JavaScript.
  details: (_node, children) => h("details", null, children),
  detailsSummary: (node, children) => h("summary", null, withTrailingBreak(node, children)),
  detailsContent: (_node, children) => h("div", { "data-type": "detailsContent" }, children),
  callout: (node, children, { dictionary }) => {
    const type = isCalloutType(node.attrs?.type) ? node.attrs.type : "note"
    return h(
      "div",
      { "data-type": "callout", "data-callout-type": type, "data-label": dictionary.callout[type] },
      children,
    )
  },
  codeBlock: (node, children, { props }) => {
    const language = getString(node.attrs?.language)
    const code = props.lowlight ? highlightCode(props.lowlight, getTextContent(node), language ?? null) : children
    return h("pre", null, [
      h("code", { className: language ? `language-${language}` : undefined }, withTrailingBreak(node, code)),
    ])
  },
  horizontalRule: () => h("hr", null),
  hardBreak: () => h("br", null),
  table: renderTable,
  tableRow: (_node, children) => h("tr", null, children),
  tableHeader: (node, children) => renderCell("th", node, children),
  tableCell: (node, children) => renderCell("td", node, children),
  image: renderImage,
  imagePlaceholder: () => null,
  video: renderVideo,
  videoPlaceholder: () => null,
  rawBlock: renderRawBlock,
  rawInline: renderRawInline,
}

const MARKS: Readonly<Record<string, MarkRenderer>> = {
  bold: (_attributes, children) => h("strong", null, children),
  italic: (_attributes, children) => h("em", null, children),
  underline: (_attributes, children) => h("u", null, children),
  strike: (_attributes, children) => h("s", null, children),
  code: (_attributes, children) => h("code", null, children),
  link: ({ href, target, rel, title, class: className }, children) => {
    // Links to `javascript:` and other unknown schemes are rendered as text.
    if (typeof href !== "string" || !isAllowedLink(href)) {
      return fragment(children)
    }
    const attributes = {
      href,
      target: getString(target),
      rel: getString(rel),
      title: getString(title),
      className: getString(className),
    }
    return h("a", attributes, children)
  },
  textStyle: ({ color }, children) => {
    const value = getStyleValue(color)
    return value ? h("span", { style: { color: value } }, children) : fragment(children)
  },
  highlight: ({ color }, children) => {
    const value = getStyleValue(color)
    return value
      ? h("mark", { "data-color": value, style: { backgroundColor: value, color: "inherit" } }, children)
      : h("mark", null, children)
  },
}

/** The types of the nodes and marks that are rendered (nodes of other extensions render their content). */
export const RENDERED_TYPES = { nodes: Object.keys(NODES), marks: Object.keys(MARKS) }

function isSameMark(a: NotraMark, b: NotraMark): boolean {
  if (a.type !== b.type) {
    return false
  }
  const first: Attributes = a.attrs ?? {}
  const second: Attributes = b.attrs ?? {}
  const keys = Object.keys(first)
  return (
    keys.length === Object.keys(second).length &&
    keys.every((key) => JSON.stringify(first[key]) === JSON.stringify(second[key]))
  )
}

function renderMark(mark: NotraMark, children: ReactNode[], context: RenderContext): ReactNode {
  const custom = context.props.renderMark?.(mark, fragment(children))
  if (custom !== null && custom !== undefined) {
    return custom
  }
  const render = Object.hasOwn(MARKS, mark.type) ? MARKS[mark.type] : undefined
  return render ? render(mark.attrs ?? {}, children) : fragment(children)
}

function renderNode(node: JSONContent, context: RenderContext): ReactNode {
  if (node.type === "text") {
    return node.text ?? ""
  }
  const children = renderContent(node.content, context)
  const custom = context.props.renderNode?.(node, fragment(children))
  if (custom !== null && custom !== undefined) {
    return custom
  }
  const type = node.type ?? ""
  const render = Object.hasOwn(NODES, type) ? NODES[type] : undefined
  // Nodes of other extensions: their content.
  return render ? render(node, children, context) : fragment(children)
}

/**
 * Renders a list of nodes. Like in the editor, nodes next to each other share
 * the elements of the marks they have in common: a link over bold and plain
 * text is one link, and highlighted text one highlight.
 */
function renderContent(nodes: JSONContent[] | undefined, context: RenderContext): ReactNode[] {
  const root: ReactNode[] = []
  const open: { mark: NotraMark; children: ReactNode[] }[] = []
  const append = (child: ReactNode) => {
    ;(open.at(-1)?.children ?? root).push(child)
  }
  const close = () => {
    const last = open.pop()
    if (last) append(renderMark(last.mark, last.children, context))
  }

  for (const node of nodes ?? []) {
    const marks = node.marks ?? []
    let shared = 0
    for (;;) {
      const current = open[shared]
      const mark = marks[shared]
      if (!current || !mark || !isSameMark(current.mark, mark)) break
      shared++
    }
    while (open.length > shared) close()
    for (const mark of marks.slice(shared)) {
      open.push({ mark, children: [] })
    }
    append(renderNode(node, context))
  }
  while (open.length > 0) close()
  return root
}

function isEmptyParagraph(node: JSONContent | undefined): boolean {
  return node?.type === "paragraph" && !node.content?.length
}

/**
 * Renders a document of notra-editor without the editor: as HTML on the
 * server (React Server Components, server-side rendering, static sites) or
 * in the browser. The content looks like in the editor with the styles of
 * `notra-editor/content.css` (or `notra-editor/styles.css`).
 *
 * @example
 * import { NotraRenderer } from "notra-editor/renderer"
 * import "notra-editor/content.css"
 *
 * <NotraRenderer content={post.content} />
 */
export function NotraRenderer(props: NotraRendererProps): ReactElement {
  const { content, className, theme } = props
  const context: RenderContext = {
    props,
    dictionary: createDictionary(props.dictionary),
    headingIds: props.headingIds ? new Map(collectHeadings(content).map(({ node, id }) => [node, id])) : undefined,
  }

  let nodes = content?.type === "doc" ? (content.content ?? []) : content ? [content] : []
  // The editor adds an empty paragraph after a last block that is not one, to type after it.
  while (isEmptyParagraph(nodes.at(-1))) {
    nodes = nodes.slice(0, -1)
  }

  const themeClassName = theme === "dark" ? "dark" : theme === "light" ? "notra-light" : undefined
  const classNames = ["notra-scope notra-content", themeClassName, className].filter(Boolean).join(" ")
  return h("div", { className: classNames }, renderContent(nodes, context))
}
