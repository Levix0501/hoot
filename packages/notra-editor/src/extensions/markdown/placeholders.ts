import { Extension, type JSONContent } from "@tiptap/core"
import { Fragment, type Node as ProseMirrorNode } from "@tiptap/pm/model"

import { IMAGE_PLACEHOLDER, VIDEO_PLACEHOLDER } from "../media-placeholder"

/**
 * Blocks that stand for content that is still to be added, such as image
 * placeholders. Markdown cannot store them: they are left out of it.
 */
const PLACEHOLDERS: ReadonlySet<string> = new Set([IMAGE_PLACEHOLDER, VIDEO_PLACEHOLDER])

/** Returns `node` without placeholders. Nodes that contain none are returned as they are. */
export function withoutPlaceholders(node: JSONContent): JSONContent {
  if (!node.content?.length) {
    return node
  }
  let changed = false
  const content: JSONContent[] = []
  for (const child of node.content) {
    if (child.type && PLACEHOLDERS.has(child.type)) {
      changed = true
      continue
    }
    const result = withoutPlaceholders(child)
    changed ||= result !== child
    content.push(result)
  }
  return changed ? { ...node, content } : node
}

/**
 * Returns `node` without placeholders. Nodes that contain none are kept, so
 * that unchanged blocks are still found by their node.
 */
export function withoutPlaceholderNodes(node: ProseMirrorNode): ProseMirrorNode {
  if (node.isTextblock || node.isLeaf) {
    return node
  }
  let changed = false
  const content: ProseMirrorNode[] = []
  node.forEach((child) => {
    if (PLACEHOLDERS.has(child.type.name)) {
      changed = true
      return
    }
    const result = withoutPlaceholderNodes(child)
    changed ||= result !== child
    content.push(result)
  })
  return changed ? node.copy(Fragment.from(content)) : node
}

/**
 * Leaves placeholders out of the Markdown of every document, instead of
 * writing blank lines for them, which would be read as empty paragraphs.
 */
export const MarkdownPlaceholders = Extension.create({
  name: "notraMarkdownPlaceholders",

  // After the extensions that extend `serialize` (`ListMarkers`): placeholders are left out before
  // they write the document, so that the lists around a placeholder are written apart.
  priority: 80,

  onBeforeCreate() {
    const manager = this.editor.markdown
    if (!manager) {
      return
    }
    const serialize = manager.serialize.bind(manager)
    manager.serialize = (content) => serialize(withoutPlaceholders(content))
  },
})
