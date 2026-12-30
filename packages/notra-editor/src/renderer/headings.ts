import type { JSONContent } from "@tiptap/core"

import { getInlineText } from "./text"

/** A heading of a document, for example an entry of a table of contents. */
export interface NotraHeadingItem {
  /** The `id` of the heading, unique in the document, which `NotraRenderer` renders with `headingIds`. */
  id: string
  /** The level of the heading, from 1 to 6. */
  level: number
  /** The text of the heading. */
  text: string
}

/** A heading with the node it was read from. */
export interface HeadingEntry extends NotraHeadingItem {
  node: JSONContent
}

/** Returns the level of a heading node, from 1 to 6. */
export function getHeadingLevel(node: JSONContent): number {
  const level = Math.trunc(Number(node.attrs?.level))
  return Number.isNaN(level) ? 1 : Math.min(Math.max(level, 1), 6)
}

/**
 * Turns the text of a heading into an id like GitHub does: in lowercase,
 * without punctuation and symbols, with a hyphen for every space. Letters and
 * numbers of every script are kept.
 */
export function slugify(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, "")
    .replace(/ /g, "-")
}

/** Returns `slug`, or `slug-1`, `slug-2`… when it is taken, and marks the result as taken. */
function createUniqueId(slug: string, taken: Map<string, number>): string {
  let id = slug
  while (taken.has(id)) {
    const count = (taken.get(slug) ?? 0) + 1
    taken.set(slug, count)
    id = `${slug}-${count}`
  }
  taken.set(id, 0)
  return id
}

/** Returns the headings of a document in document order, with their nodes. */
export function collectHeadings(content: JSONContent | null | undefined): HeadingEntry[] {
  const headings: HeadingEntry[] = []
  const taken = new Map<string, number>()

  const visit = (node: JSONContent) => {
    if (node.type === "heading") {
      const text = getInlineText(node.content, " ").trim()
      const id = createUniqueId(slugify(text) || "heading", taken)
      headings.push({ node, id, level: getHeadingLevel(node), text })
      return
    }
    node.content?.forEach(visit)
  }

  if (content) {
    visit(content)
  }
  return headings
}

/**
 * Returns the headings of a document, for example to build a table of
 * contents. Their ids are the ids that `NotraRenderer` gives headings with
 * `headingIds`: the text of the heading like GitHub writes it
 * (`Getting started` is `getting-started`), with a number for repeated
 * headings (`getting-started-1`).
 */
export function getHeadings(content: JSONContent | null | undefined): NotraHeadingItem[] {
  return collectHeadings(content).map(({ id, level, text }) => ({ id, level, text }))
}
