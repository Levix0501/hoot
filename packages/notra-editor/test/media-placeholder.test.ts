import type { Editor, JSONContent } from "@tiptap/core"
import type { Node as ProseMirrorNode } from "@tiptap/pm/model"
import { NodeSelection } from "@tiptap/pm/state"
import { afterEach, describe, expect, it, vi } from "vitest"

import { insertVideoFiles, uploadToPlaceholder } from "../src/extensions/media-placeholder"
import { createDefaultSlashCommands } from "../src/extensions/slash-command/items"
import { createDictionary } from "../src/i18n/dictionary"
import { createMarkdownEditor, createTestEditor, pressKey } from "./utils"

const PLACEHOLDER = '<div data-type="image-placeholder"></div>'
const VIDEO_PLACEHOLDER = '<div data-type="video-placeholder"></div>'

function types(editor: Editor): string[] {
  return editor.getJSON().content?.map((node) => node.type ?? "") ?? []
}

function selectedNode(editor: Editor): ProseMirrorNode | null {
  const { selection } = editor.state
  return selection instanceof NodeSelection ? selection.node : null
}

function nodeAt(editor: Editor, pos: number): ProseMirrorNode {
  const node = editor.state.doc.nodeAt(pos)
  if (!node) throw new Error(`No node at ${pos}`)
  return node
}

function element(editor: Editor, pos: number): HTMLElement {
  return editor.view.nodeDOM(pos) as HTMLElement
}

/**
 * Clicks the node at `pos` through the mouse handlers of the editor (jsdom
 * has no layout for ProseMirror to find the clicked position).
 */
function click(editor: Editor, pos: number): boolean {
  const { view } = editor
  const node = nodeAt(editor, pos)
  const press = new MouseEvent("mousedown")
  Object.defineProperty(press, "target", { value: element(editor, pos) })
  view.someProp("handleDOMEvents", (handlers) => handlers.mousedown?.(view, press))
  return (
    view.someProp("handleClickOn", (handler) => handler(view, pos, node, pos, new MouseEvent("click"), true)) ?? false
  )
}

function deferred() {
  let resolve: (src: string) => void = () => {}
  let reject: (error: Error) => void = () => {}
  const promise = new Promise<string>((onResolve, onReject) => {
    resolve = onResolve
    reject = onReject
  })
  return { promise, resolve, reject }
}

const file = () => new File(["x"], "photo.png", { type: "image/png" })
const videoFile = () => new File(["x"], "clip.mp4", { type: "video/mp4" })

function list(text: string): JSONContent {
  return {
    type: "bulletList",
    content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text }] }] }],
  }
}

describe("image placeholder", () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("is inserted by the /image command in place of its paragraph, selected, and opens its panel", () => {
    const editor = createTestEditor("<p>Intro</p><p>/image</p>")
    const opened = vi.fn()
    editor.storage.imagePlaceholder.store.onOpen(opened)
    const image = createDefaultSlashCommands(createDictionary(), editor).find((item) => item.id === "image")

    // The cursor is after the typed command.
    editor.commands.setTextSelection(14)
    image?.run({ editor, range: { from: 8, to: 14 } })

    expect(types(editor)).toEqual(["paragraph", "imagePlaceholder", "paragraph"])
    expect(selectedNode(editor)?.type.name).toBe("imagePlaceholder")
    expect(opened).toHaveBeenCalledExactlyOnceWith(selectedNode(editor))
  })

  it("is inserted after the text before the cursor", () => {
    const editor = createTestEditor("<p>Text</p>")
    editor.chain().setTextSelection(5).insertImagePlaceholder().run()
    expect(types(editor)).toEqual(["paragraph", "imagePlaceholder", "paragraph"])
    expect(selectedNode(editor)?.type.name).toBe("imagePlaceholder")
  })

  it("is not offered without images", () => {
    const editor = createTestEditor("<p></p>", "html", { features: { image: false } })
    expect(editor.schema.nodes.imagePlaceholder).toBeUndefined()
  })

  it("opens its panel when it is clicked, and the click that closes its panel leaves it closed", () => {
    const editor = createTestEditor(`<p>A</p>${PLACEHOLDER}<p>B</p>`)
    const { store } = editor.storage.imagePlaceholder
    const opened = vi.fn()
    store.onOpen(opened)
    const placeholder = nodeAt(editor, 3)

    expect(click(editor, 3)).toBe(true)
    expect(selectedNode(editor)).toBe(placeholder)
    expect(opened).toHaveBeenCalledTimes(1)

    // The press closes the open panel (it takes the focus from it).
    store.shown = placeholder
    click(editor, 3)
    expect(opened).toHaveBeenCalledTimes(1)

    store.shown = null
    click(editor, 3)
    expect(opened).toHaveBeenCalledTimes(2)
  })

  it("opens its panel when Enter is pressed while it is selected", () => {
    const editor = createTestEditor(`${PLACEHOLDER}<p>B</p>`)
    const opened = vi.fn()
    editor.storage.imagePlaceholder.store.onOpen(opened)
    editor.commands.setNodeSelection(0)

    expect(pressKey(editor, "Enter")).toBe(true)
    expect(opened).toHaveBeenCalledExactlyOnceWith(nodeAt(editor, 0))
    expect(types(editor)).toEqual(["imagePlaceholder", "paragraph"])
  })

  it("adds a paragraph after it with Enter when no panel opens", () => {
    const editor = createTestEditor(`<p>A</p>${PLACEHOLDER}<p>B</p>`)
    editor.commands.setNodeSelection(3)

    expect(pressKey(editor, "Enter")).toBe(true)
    expect(types(editor)).toEqual(["paragraph", "imagePlaceholder", "paragraph", "paragraph"])
  })

  it("shows its label", () => {
    const editor = createTestEditor(`${PLACEHOLDER}<p></p>`)
    expect(element(editor, 0).dataset.label).toBe("Add an image")
  })

  it("is kept in HTML", () => {
    const editor = createTestEditor(`<p>A</p>${PLACEHOLDER}<p>B</p>`)
    expect(types(editor)).toEqual(["paragraph", "imagePlaceholder", "paragraph"])
    expect(editor.getHTML()).toBe(`<p>A</p>${PLACEHOLDER}<p>B</p>`)
  })

  it("shows the upload and is replaced by the uploaded image", async () => {
    const upload = deferred()
    const editor = createTestEditor(`${PLACEHOLDER}<p></p>`, "html", { uploadImage: () => upload.promise })
    editor.commands.setNodeSelection(0)

    const done = uploadToPlaceholder(editor, nodeAt(editor, 0), file())
    expect(element(editor, 0).dataset.status).toBe("uploading")
    expect(element(editor, 0).dataset.statusLabel).toBe("Uploading…")

    upload.resolve("https://example.com/photo.png")
    await done
    expect(editor.getJSON().content?.[0]).toMatchObject({
      type: "image",
      attrs: { src: "https://example.com/photo.png" },
    })
    expect(selectedNode(editor)?.type.name).toBe("image")
  })

  it("shows a failed upload", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    const upload = deferred()
    const editor = createTestEditor(`${PLACEHOLDER}<p></p>`, "html", { uploadImage: () => upload.promise })

    const done = uploadToPlaceholder(editor, nodeAt(editor, 0), file())
    upload.reject(new Error("Offline"))
    await done
    expect(types(editor)).toEqual(["imagePlaceholder", "paragraph"])
    expect(element(editor, 0).dataset.status).toBe("error")
    expect(element(editor, 0).dataset.statusLabel).toBe("Upload failed. Please try again.")
  })

  it("keeps the upload when the placeholder is moved", async () => {
    const upload = deferred()
    const editor = createTestEditor(`${PLACEHOLDER}<p>Text</p>`, "html", { uploadImage: () => upload.promise })
    const placeholder = nodeAt(editor, 0)

    const done = uploadToPlaceholder(editor, placeholder, file())
    const tr = editor.state.tr.delete(0, 1)
    editor.view.dispatch(tr.insert(tr.doc.content.size, placeholder))
    expect(types(editor)).toEqual(["paragraph", "imagePlaceholder", "paragraph"])
    expect(element(editor, 6).dataset.status).toBe("uploading")

    upload.resolve("photo.png")
    await done
    expect(types(editor)).toEqual(["paragraph", "image", "paragraph"])
  })

  it("drops the image when the placeholder is deleted while uploading", async () => {
    const upload = deferred()
    const editor = createTestEditor(`${PLACEHOLDER}<p>Text</p>`, "html", { uploadImage: () => upload.promise })

    const done = uploadToPlaceholder(editor, nodeAt(editor, 0), file())
    editor.commands.deleteRange({ from: 0, to: 1 })
    upload.resolve("photo.png")
    await done
    expect(types(editor)).toEqual(["paragraph"])
  })

  describe("Markdown", () => {
    it("leaves placeholders out", () => {
      const editor = createTestEditor(`<p>A</p>${PLACEHOLDER}<blockquote><p>B</p>${PLACEHOLDER}</blockquote>`)
      expect(editor.getMarkdown()).toBe("A\n\n> B")
    })

    it("writes the lists around a placeholder apart", () => {
      const editor = createTestEditor({ type: "doc", content: [list("a"), { type: "imagePlaceholder" }, list("b")] })
      expect(editor.getMarkdown()).toBe("- a\n\n* b")
    })

    it("writes unchanged blocks around placeholders verbatim", () => {
      const source = "Intro\n\n* item\n\n> Quote\n"
      const editor = createMarkdownEditor(source)
      editor.commands.insertContentAt(7, { type: "imagePlaceholder" })
      // At the end of the quote.
      let quoteEnd = -1
      editor.state.doc.forEach((node, offset) => {
        if (node.type.name === "blockquote") quoteEnd = offset + node.nodeSize - 1
      })
      editor.commands.insertContentAt(quoteEnd, { type: "imagePlaceholder" })

      expect(types(editor)).toEqual(["paragraph", "imagePlaceholder", "bulletList", "blockquote", "paragraph"])
      expect(editor.getJSON().content?.[3]?.content?.map((node) => node.type)).toEqual([
        "paragraph",
        "imagePlaceholder",
      ])
      expect(editor.getMarkdown()).toBe(source)
    })
  })
})

describe("video placeholder", () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("is inserted by the /video command in place of its paragraph, selected, and opens its panel", () => {
    const editor = createTestEditor("<p>Intro</p><p>/video</p>")
    const opened = vi.fn()
    editor.storage.videoPlaceholder.store.onOpen(opened)
    const imageOpened = vi.fn()
    editor.storage.imagePlaceholder.store.onOpen(imageOpened)
    const video = createDefaultSlashCommands(createDictionary(), editor).find((item) => item.id === "video")

    editor.commands.setTextSelection(14)
    video?.run({ editor, range: { from: 8, to: 14 } })

    expect(types(editor)).toEqual(["paragraph", "videoPlaceholder", "paragraph"])
    expect(selectedNode(editor)?.type.name).toBe("videoPlaceholder")
    expect(opened).toHaveBeenCalledExactlyOnceWith(selectedNode(editor))
    expect(imageOpened).not.toHaveBeenCalled()
  })

  it("is not offered without videos", () => {
    const editor = createTestEditor("<p></p>", "html", { features: { video: false } })
    expect(editor.schema.nodes.videoPlaceholder).toBeUndefined()
    expect(editor.schema.nodes.imagePlaceholder).toBeDefined()
    expect(createDefaultSlashCommands(createDictionary(), editor).map((item) => item.id)).not.toContain("video")
  })

  it("opens its panel when it is clicked or Enter is pressed while it is selected", () => {
    const editor = createTestEditor(`<p>A</p>${VIDEO_PLACEHOLDER}<p>B</p>`)
    const opened = vi.fn()
    editor.storage.videoPlaceholder.store.onOpen(opened)

    expect(click(editor, 3)).toBe(true)
    expect(opened).toHaveBeenCalledExactlyOnceWith(nodeAt(editor, 3))
    expect(pressKey(editor, "Enter")).toBe(true)
    expect(opened).toHaveBeenCalledTimes(2)
  })

  it("shows its label and is kept in HTML", () => {
    const editor = createTestEditor(`<p>A</p>${VIDEO_PLACEHOLDER}<p>B</p>`)
    expect(types(editor)).toEqual(["paragraph", "videoPlaceholder", "paragraph"])
    expect(element(editor, 3).dataset.label).toBe("Add a video")
    expect(editor.getHTML()).toBe(`<p>A</p>${VIDEO_PLACEHOLDER}<p>B</p>`)
  })

  it("shows the upload and is replaced by the uploaded video", async () => {
    const upload = deferred()
    const uploadVideo = vi.fn(() => upload.promise)
    const editor = createTestEditor(`${VIDEO_PLACEHOLDER}<p></p>`, "html", { uploadVideo })
    editor.commands.setNodeSelection(0)

    const done = uploadToPlaceholder(editor, nodeAt(editor, 0), videoFile())
    expect(uploadVideo).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ name: "clip.mp4" }))
    expect(element(editor, 0).dataset.status).toBe("uploading")
    expect(element(editor, 0).dataset.statusLabel).toBe("Uploading…")

    upload.resolve("https://example.com/clip.mp4")
    await done
    expect(editor.getJSON().content?.[0]).toEqual({ type: "video", attrs: { src: "https://example.com/clip.mp4" } })
    expect(selectedNode(editor)?.type.name).toBe("video")
  })

  it("shows a failed upload, also without a handler to upload videos", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    const editor = createTestEditor(`${VIDEO_PLACEHOLDER}<p></p>`)

    await uploadToPlaceholder(editor, nodeAt(editor, 0), videoFile())
    expect(types(editor)).toEqual(["videoPlaceholder", "paragraph"])
    expect(element(editor, 0).dataset.status).toBe("error")
    expect(element(editor, 0).dataset.statusLabel).toBe("Upload failed. Please try again.")
  })

  it("is left out of Markdown", () => {
    const editor = createTestEditor({ type: "doc", content: [list("a"), { type: "videoPlaceholder" }, list("b")] })
    expect(editor.getMarkdown()).toBe("- a\n\n* b")
  })

  describe("video files", () => {
    it("are uploaded into placeholders where they are dropped", async () => {
      const uploads = [deferred(), deferred()]
      const uploadVideo = vi.fn(() => uploads[uploadVideo.mock.calls.length - 1]?.promise ?? Promise.reject())
      const editor = createTestEditor("<p>A</p><p>B</p>", "html", { uploadVideo })

      // At the start of the second paragraph.
      insertVideoFiles(editor, [videoFile(), file(), videoFile()], 4)
      expect(types(editor)).toEqual(["paragraph", "videoPlaceholder", "videoPlaceholder", "paragraph"])
      expect(uploadVideo).toHaveBeenCalledTimes(2)
      expect(element(editor, 3).dataset.status).toBe("uploading")

      uploads[1]?.resolve("second.mp4")
      uploads[0]?.resolve("first.mp4")
      await Promise.all(uploads.map((upload) => upload.promise))
      await vi.waitFor(() => expect(types(editor)).toEqual(["paragraph", "video", "video", "paragraph"]))
      expect(
        editor
          .getJSON()
          .content?.slice(1, 3)
          .map((node) => node.attrs?.src),
      ).toEqual(["first.mp4", "second.mp4"])
    })

    it("are not inserted without a handler to upload them", () => {
      const editor = createTestEditor("<p>A</p>")
      insertVideoFiles(editor, [videoFile()], 1)
      expect(types(editor)).toEqual(["paragraph"])
    })
  })
})
