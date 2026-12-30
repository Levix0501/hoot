import { type Command, type Editor, mergeAttributes, Node } from "@tiptap/core"
import type { NodeType, Node as ProseMirrorNode } from "@tiptap/pm/model"
import { NodeSelection, Plugin, PluginKey, type Transaction } from "@tiptap/pm/state"
import { Decoration, DecorationSet } from "@tiptap/pm/view"

import { resolveImageSource } from "./image-upload"
import { getNotraStorage, NOTRA_STORAGE_UPDATED } from "./notra-core"
import { getBlockInsertPosition } from "./table"

/** The media that placeholders are added for, which is also the node that replaces them. */
export type PlaceholderMedia = "image" | "video"

/** The name of the image placeholder node. */
export const IMAGE_PLACEHOLDER = "imagePlaceholder"

/** The name of the video placeholder node. */
export const VIDEO_PLACEHOLDER = "videoPlaceholder"

type PlaceholderName = typeof IMAGE_PLACEHOLDER | typeof VIDEO_PLACEHOLDER

/** The names of the placeholder nodes, by their media. */
export const PLACEHOLDERS: Readonly<Record<PlaceholderMedia, PlaceholderName>> = {
  image: IMAGE_PLACEHOLDER,
  video: VIDEO_PLACEHOLDER,
}

/** The upload into a placeholder: in progress or failed. */
export type MediaPlaceholderStatus = "uploading" | "error"

type OpenListener = (placeholder: ProseMirrorNode) => void

/**
 * The state of the placeholders of one media that is not part of the
 * document: their uploads, and the requests to open the panel of one.
 * Placeholders are identified by their node, which stays the same while a
 * placeholder is moved and when undo brings it back.
 */
export class MediaPlaceholderStore {
  private readonly statuses = new Map<ProseMirrorNode, MediaPlaceholderStatus>()
  private readonly listeners = new Set<OpenListener>()

  /** The placeholder whose panel is open, set by the panel. */
  shown: ProseMirrorNode | null = null

  /** Whether an upload is in progress or failed for any placeholder. */
  hasStatuses(): boolean {
    return this.statuses.size > 0
  }

  getStatus(placeholder: ProseMirrorNode): MediaPlaceholderStatus | undefined {
    return this.statuses.get(placeholder)
  }

  /** Sets the status of a placeholder, or clears it with `null`. */
  setStatus(placeholder: ProseMirrorNode, status: MediaPlaceholderStatus | null): void {
    if (status) {
      this.statuses.set(placeholder, status)
    } else {
      this.statuses.delete(placeholder)
    }
  }

  /** Forgets the failed uploads of the placeholders that are not in `found`, which were deleted. */
  forgetFailures(found: ReadonlySet<ProseMirrorNode>): void {
    for (const [placeholder, status] of this.statuses) {
      if (status === "error" && !found.has(placeholder)) this.statuses.delete(placeholder)
    }
  }

  /** Calls `listener` when the panel of a placeholder is to be opened. Returns a function that removes it. */
  onOpen(listener: OpenListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** Opens the panel of `placeholder` in the editor view. Returns `false` without a panel. */
  open(placeholder: ProseMirrorNode): boolean {
    for (const listener of this.listeners) listener(placeholder)
    return this.listeners.size > 0
  }
}

export interface MediaPlaceholderStorage {
  store: MediaPlaceholderStore
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    imagePlaceholder: {
      /**
       * Inserts an image placeholder at the selection and opens its panel,
       * where an image is uploaded or embedded from a link. The placeholder
       * stays in the document until an image replaces it or it is deleted.
       */
      insertImagePlaceholder: () => ReturnType
    }
    videoPlaceholder: {
      /**
       * Inserts a video placeholder at the selection and opens its panel,
       * where a video is uploaded or embedded from a link. The placeholder
       * stays in the document until a video replaces it or it is deleted.
       */
      insertVideoPlaceholder: () => ReturnType
    }
  }

  interface Storage {
    imagePlaceholder: MediaPlaceholderStorage
    videoPlaceholder: MediaPlaceholderStorage
  }
}

/** Transaction meta with the placeholder whose panel opens once the transaction is applied. */
const OPEN_PANEL_META = "notraOpenPlaceholderPanel"

/** Transaction meta that redraws placeholders after their statuses changed. */
const STATUS_META = "notraPlaceholderStatus"

/** The media of the placeholder nodes, by their name. */
const PLACEHOLDER_MEDIA: Readonly<Record<string, PlaceholderMedia>> = {
  [IMAGE_PLACEHOLDER]: "image",
  [VIDEO_PLACEHOLDER]: "video",
}

/** Returns the media that replaces a placeholder, or `null` for other nodes. */
export function getPlaceholderMedia(node: ProseMirrorNode): PlaceholderMedia | null {
  return PLACEHOLDER_MEDIA[node.type.name] ?? null
}

/** Returns the store of the placeholders of `media`. */
export function getPlaceholderStore(editor: Editor, media: PlaceholderMedia): MediaPlaceholderStore {
  return editor.storage[PLACEHOLDERS[media]].store
}

/** Returns the position of `placeholder` in `doc`, or `null` when it is not in the document. */
export function findPlaceholder(doc: ProseMirrorNode, placeholder: ProseMirrorNode): number | null {
  let found: number | null = null
  doc.descendants((node, pos) => {
    if (found !== null) return false
    if (node === placeholder) {
      found = pos
      return false
    }
    // Placeholders are blocks, which text blocks do not contain.
    return !node.isTextblock
  })
  return found
}

/**
 * Replaces `placeholder` with its media (an image or a video) in `tr`. The
 * media is selected when the placeholder was. Returns `false` when the
 * placeholder is no longer in the document.
 */
export function replacePlaceholder(
  tr: Transaction,
  placeholder: ProseMirrorNode,
  attributes: { src: string; alt?: string },
): boolean {
  const media = getPlaceholderMedia(placeholder)
  const type = media ? tr.doc.type.schema.nodes[media] : undefined
  const pos = findPlaceholder(tr.doc, placeholder)
  if (!type || pos === null) {
    return false
  }
  const selected = tr.selection instanceof NodeSelection && tr.selection.node === placeholder
  tr.replaceWith(pos, pos + placeholder.nodeSize, type.create(attributes))
  if (selected) {
    tr.setSelection(NodeSelection.create(tr.doc, pos))
  }
  return true
}

/**
 * Whether files of `media` can be uploaded: videos need an `uploadVideo`
 * handler, while images are embedded as data URLs without an `uploadImage` one.
 */
export function canUploadMedia(editor: Editor, media: PlaceholderMedia): boolean {
  return media === "image" || getNotraStorage(editor).uploadVideo !== undefined
}

/** Uploads a file of `media` and resolves with the `src` to store. */
function uploadMedia(editor: Editor, media: PlaceholderMedia, file: File): Promise<string> {
  if (media === "image") {
    return resolveImageSource(editor, file)
  }
  const { uploadVideo } = getNotraStorage(editor)
  return uploadVideo ? uploadVideo(file) : Promise.reject(new Error("No `uploadVideo` handler is configured."))
}

/** Redraws the placeholders after their statuses changed. */
function refresh(editor: Editor): void {
  if (!editor.isDestroyed) {
    editor.view.dispatch(editor.state.tr.setMeta(STATUS_META, true))
  }
}

/**
 * Uploads a file into a placeholder, which shows the upload until the media
 * replaces it. A failed upload is shown on the placeholder, which can be
 * opened again to pick another file.
 */
export async function uploadToPlaceholder(editor: Editor, placeholder: ProseMirrorNode, file: File): Promise<void> {
  const media = getPlaceholderMedia(placeholder)
  if (!media) {
    return
  }
  const store = getPlaceholderStore(editor, media)
  store.setStatus(placeholder, "uploading")
  refresh(editor)

  let src: string
  try {
    src = await uploadMedia(editor, media, file)
  } catch (error) {
    console.error(`[notra-editor] Failed to upload ${media}:`, error)
    store.setStatus(placeholder, "error")
    refresh(editor)
    return
  }

  store.setStatus(placeholder, null)
  // When the placeholder was deleted while uploading, the media is dropped.
  if (!editor.isDestroyed && !editor.commands.command(({ tr }) => replacePlaceholder(tr, placeholder, { src }))) {
    refresh(editor)
  }
}

/**
 * Uploads video files into placeholders inserted at `position` (defaults to
 * the selection), which show the uploads until the videos replace them.
 * Without an `uploadVideo` handler, videos cannot be stored: nothing is inserted.
 */
export function insertVideoFiles(editor: Editor, files: readonly File[], position?: number): void {
  const type = editor.schema.nodes[VIDEO_PLACEHOLDER]
  if (!type || !canUploadMedia(editor, "video")) {
    return
  }
  let insertAt = position ?? editor.state.selection.from
  for (const file of files) {
    if (!file.type.startsWith("video/")) {
      continue
    }
    const placeholder = type.create()
    // Videos go after tables whose cells only hold text.
    insertAt = getBlockInsertPosition(editor.state.doc, Math.min(insertAt, editor.state.doc.content.size))
    editor.chain().insertContentAt(insertAt, placeholder).focus().run()
    const pos = findPlaceholder(editor.state.doc, placeholder)
    if (pos === null) {
      continue
    }
    insertAt = pos + placeholder.nodeSize
    void uploadToPlaceholder(editor, placeholder, file)
  }
}

function createStatusDecorations(
  doc: ProseMirrorNode,
  store: MediaPlaceholderStore,
  labels: { uploading: string; uploadError: string },
): DecorationSet {
  if (!store.hasStatuses()) {
    return DecorationSet.empty
  }
  const found = new Set<ProseMirrorNode>()
  const decorations: Decoration[] = []
  doc.descendants((node, pos) => {
    const status = store.getStatus(node)
    if (status) {
      found.add(node)
      const uploading = status === "uploading"
      decorations.push(
        Decoration.node(pos, pos + node.nodeSize, {
          "data-status": status,
          "data-status-label": uploading ? labels.uploading : labels.uploadError,
          ...(uploading ? { "aria-busy": "true" } : {}),
        }),
      )
    }
    return !node.isTextblock
  })
  store.forgetFailures(found)
  return DecorationSet.create(doc, decorations)
}

/** Inserts a placeholder of `type` at the selection, selects it and opens its panel. */
function insertPlaceholder(type: NodeType): Command {
  return ({ commands, tr, dispatch }) => {
    const placeholder = type.create()
    if (!commands.insertContent(placeholder)) {
      return false
    }
    const pos = dispatch ? findPlaceholder(tr.doc, placeholder) : null
    if (pos !== null) {
      tr.setSelection(NodeSelection.create(tr.doc, pos)).setMeta(OPEN_PANEL_META, placeholder)
    }
    return true
  }
}

/** Returns the `data-type` of the HTML element of the placeholder node named `name`. */
function getHtmlType(name: string): string {
  return `${PLACEHOLDER_MEDIA[name] ?? "image"}-placeholder`
}

/** The placeholder node of a media, which the image and the video placeholders extend. */
const MediaPlaceholder = Node.create<Record<string, never>, MediaPlaceholderStorage>({
  name: "mediaPlaceholder",

  group: "block",

  atom: true,

  draggable: true,

  parseHTML() {
    return [{ tag: `div[data-type="${getHtmlType(this.name)}"]` }]
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-type": getHtmlType(this.name) })]
  },

  renderMarkdown() {
    return ""
  },

  addStorage() {
    return { store: new MediaPlaceholderStore() }
  },

  addKeyboardShortcuts() {
    return {
      // Opens the panel of the selected placeholder, like clicking it.
      Enter: () => {
        const { selection } = this.editor.state
        if (!(selection instanceof NodeSelection) || selection.node.type !== this.type) {
          return false
        }
        return this.storage.store.getStatus(selection.node) !== "uploading" && this.storage.store.open(selection.node)
      },
    }
  },

  addProseMirrorPlugins() {
    const { editor, type } = this
    const { store } = this.storage
    const media = PLACEHOLDER_MEDIA[this.name] ?? "image"
    const key = new PluginKey<DecorationSet>(this.name)
    const decorate = (doc: ProseMirrorNode) =>
      createStatusDecorations(doc, store, getNotraStorage(editor).dictionary[media])
    // The placeholder pressed while its panel was open: the press closes the panel, which its click must not open again.
    let pressed: ProseMirrorNode | null = null

    return [
      new Plugin({
        key,
        state: {
          init: (_config, state) => decorate(state.doc),
          apply: (tr, decorations, _oldState, newState) =>
            tr.docChanged || tr.getMeta(STATUS_META) || tr.getMeta(NOTRA_STORAGE_UPDATED)
              ? decorate(newState.doc)
              : decorations,
        },
        props: {
          decorations: (state) => key.getState(state),
          handleDOMEvents: {
            mousedown: (view, event) => {
              const { shown } = store
              const pos = shown ? findPlaceholder(view.state.doc, shown) : null
              const dom = pos === null ? null : view.nodeDOM(pos)
              pressed = shown && dom?.contains(event.target as globalThis.Node | null) ? shown : null
              return false
            },
          },
          // Selects the placeholder and opens its panel, or leaves it closed when the press closed it.
          handleClickOn: (view, _pos, node, nodePos, _event, direct) => {
            if (!direct || node.type !== type || !view.editable) {
              return false
            }
            view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, nodePos)))
            const toggled = pressed === node
            pressed = null
            if (!toggled && store.getStatus(node) !== "uploading") {
              store.open(node)
            }
            return true
          },
        },
      }),
    ]
  },

  onTransaction({ transaction }) {
    const placeholder = transaction.getMeta(OPEN_PANEL_META) as ProseMirrorNode | undefined
    if (placeholder?.type === this.type) {
      this.storage.store.open(placeholder)
    }
  },
})

/**
 * A placeholder for an image, inserted by the `/image` command like in
 * Notion: a block with a panel to upload an image or embed one from a link,
 * which the image replaces. Closing the panel keeps the placeholder: clicking
 * it, or pressing Enter while it is selected, opens the panel again.
 *
 * HTML and JSON keep placeholders (`<div data-type="image-placeholder">`).
 * Markdown cannot store them: they are left out of it.
 */
export const ImagePlaceholder = MediaPlaceholder.extend({
  name: IMAGE_PLACEHOLDER,

  addCommands() {
    return { insertImagePlaceholder: () => insertPlaceholder(this.type) }
  },
})

/**
 * A placeholder for a video, inserted by the `/video` command: like the
 * `ImagePlaceholder`, with a panel to upload a video or embed one from a
 * link (`<div data-type="video-placeholder">` in HTML).
 */
export const VideoPlaceholder = MediaPlaceholder.extend({
  name: VIDEO_PLACEHOLDER,

  addCommands() {
    return { insertVideoPlaceholder: () => insertPlaceholder(this.type) }
  },
})
