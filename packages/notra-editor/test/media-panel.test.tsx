import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import type { Editor } from "@tiptap/core"
import { describe, expect, it } from "vitest"

import { NotraEditor, type NotraEditorProps } from "../src/components/notra-editor"
import { pressKey } from "./utils"

async function renderEditor(props: NotraEditorProps = {}) {
  let editor: Editor | undefined
  const result = render(
    <NotraEditor
      content="<p>Intro</p><p></p>"
      {...props}
      onCreate={(instance) => {
        editor = instance
      }}
    />,
  )
  await waitFor(() => expect(editor).toBeDefined())
  const content = result.container.querySelector<HTMLElement>(".notra-content")
  if (!content) throw new Error("Editor content was not rendered")
  return { editor: editor as Editor, content }
}

/** Inserts a placeholder like the `/image` or `/video` command and waits for its panel. */
async function insertPlaceholder(editor: Editor, media: "image" | "video" = "image") {
  act(() => {
    const chain = editor.chain().focus().setTextSelection(8)
    ;(media === "image" ? chain.insertImagePlaceholder() : chain.insertVideoPlaceholder()).run()
  })
  const dialog = await screen.findByRole("dialog", { name: media === "image" ? "Add an image" : "Add a video" })
  // The panel takes the focus once it is shown.
  await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true))
  return dialog
}

/** Chooses the link tab of the open panel and returns its input. */
async function chooseLinkTab() {
  fireEvent.click(screen.getByRole("tab", { name: "Link" }))
  return screen.findByRole("textbox", { name: "Paste the image link…" })
}

const placeholderOf = (content: HTMLElement) => content.querySelector<HTMLElement>('[data-type="image-placeholder"]')

describe("image panel", () => {
  it("opens below the placeholder on the upload tab, and the placeholder stays when it closes", async () => {
    const { editor, content } = await renderEditor()
    await insertPlaceholder(editor)
    const uploadTab = screen.getByRole("tab", { name: "Upload" })

    expect(uploadTab.getAttribute("aria-selected")).toBe("true")
    expect(screen.getByRole("button", { name: "Upload image" })).toBeDefined()
    expect(placeholderOf(content)?.dataset.label).toBe("Add an image")
    await waitFor(() => expect(document.activeElement).toBe(uploadTab))

    fireEvent.keyDown(uploadTab, { key: "Escape" })
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(placeholderOf(content)).not.toBeNull()
    expect(editor.getHTML()).toBe('<p>Intro</p><div data-type="image-placeholder"></div><p></p>')
  })

  it("focuses itself rather than its tab when a pointer press opens it", async () => {
    const { editor } = await renderEditor()
    fireEvent.pointerDown(document.body)
    const dialog = await insertPlaceholder(editor)
    await waitFor(() => expect(document.activeElement).toBe(dialog))
  })

  it("focuses the link input when the link tab is chosen", async () => {
    const { editor } = await renderEditor()
    await insertPlaceholder(editor)

    const input = await chooseLinkTab()
    await waitFor(() => expect(document.activeElement).toBe(input))
  })

  it("opens again on the upload tab when Enter is pressed on the selected placeholder", async () => {
    const { editor } = await renderEditor()
    await insertPlaceholder(editor)
    const input = await chooseLinkTab()
    fireEvent.keyDown(input, { key: "Escape" })
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())

    act(() => {
      pressKey(editor, "Enter")
    })
    expect(await screen.findByRole("dialog", { name: "Add an image" })).toBeDefined()
    expect(screen.getByRole("tab", { name: "Upload" }).getAttribute("aria-selected")).toBe("true")
  })

  it("embeds an image from a link in place of the placeholder", async () => {
    const { editor, content } = await renderEditor()
    await insertPlaceholder(editor)
    const input = await chooseLinkTab()

    fireEvent.change(input, { target: { value: " https://example.com/photo.png " } })
    fireEvent.click(screen.getByRole("button", { name: "Embed image" }))

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(placeholderOf(content)).toBeNull()
    expect(editor.getHTML()).toContain('<img src="https://example.com/photo.png">')
  })

  it("uploads an image into the placeholder", async () => {
    let finish: (src: string) => void = () => {}
    const { editor, content } = await renderEditor({
      uploadImage: () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    })
    await insertPlaceholder(editor)

    const fileInput = document.querySelector<HTMLInputElement>('input[type="file"]')
    if (!fileInput) throw new Error("The file input was not rendered")
    act(() => {
      fireEvent.change(fileInput, { target: { files: [new File(["x"], "photo.png", { type: "image/png" })] } })
    })

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(placeholderOf(content)?.dataset.status).toBe("uploading")

    await act(async () => {
      finish("https://example.com/photo.png")
    })
    expect(placeholderOf(content)).toBeNull()
    expect(editor.getHTML()).toContain('<img src="https://example.com/photo.png">')
  })

  it("closes when the placeholder is deleted", async () => {
    const { editor } = await renderEditor()
    await insertPlaceholder(editor)

    act(() => {
      editor.commands.deleteSelection()
    })
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  })
})

describe("video panel", () => {
  it("only embeds links without a handler to upload videos", async () => {
    const { editor, content } = await renderEditor()
    const dialog = await insertPlaceholder(editor, "video")

    expect(screen.queryByRole("tab")).toBeNull()
    expect(dialog.querySelector('input[type="file"]')).toBeNull()
    const input = screen.getByRole("textbox", { name: "Paste the video link…" })
    await waitFor(() => expect(document.activeElement).toBe(input))

    fireEvent.change(input, { target: { value: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s" } })
    fireEvent.click(screen.getByRole("button", { name: "Embed video" }))

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(content.querySelector('[data-type="video-placeholder"]')).toBeNull()
    expect(editor.getJSON().content?.[1]).toEqual({
      type: "video",
      attrs: { src: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=42" },
    })
    expect(content.querySelector('[data-type="video"] iframe')).not.toBeNull()
  })

  it("uploads a video into the placeholder", async () => {
    let finish: (src: string) => void = () => {}
    const { editor, content } = await renderEditor({
      uploadVideo: () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    })
    const dialog = await insertPlaceholder(editor, "video")
    expect(screen.getByRole("tab", { name: "Upload" }).getAttribute("aria-selected")).toBe("true")
    expect(screen.getByRole("button", { name: "Upload video" })).toBeDefined()

    const fileInput = dialog.querySelector<HTMLInputElement>('input[type="file"]')
    if (!fileInput) throw new Error("The file input was not rendered")
    expect(fileInput.accept).toBe("video/*")
    act(() => {
      fireEvent.change(fileInput, { target: { files: [new File(["x"], "clip.mp4", { type: "video/mp4" })] } })
    })

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    const placeholder = content.querySelector<HTMLElement>('[data-type="video-placeholder"]')
    expect(placeholder?.dataset.status).toBe("uploading")

    await act(async () => {
      finish("https://example.com/clip.mp4")
    })
    expect(content.querySelector('[data-type="video-placeholder"]')).toBeNull()
    expect(editor.getHTML()).toContain('<video src="https://example.com/clip.mp4" controls=""></video>')
  })
})
