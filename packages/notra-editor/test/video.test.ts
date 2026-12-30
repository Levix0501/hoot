import type { Editor, JSONContent } from "@tiptap/core"
import { afterEach, describe, expect, it, vi } from "vitest"

import { markdownFeatures } from "../src/extensions/features"
import { getVideoEmbed, getVideoSource } from "../src/extensions/video-embed"
import { createMarkdownEditor, createTestEditor } from "./utils"

let editor: Editor | undefined

afterEach(() => {
  editor?.destroy()
  editor = undefined
  vi.restoreAllMocks()
})

function load(content: string, contentType: "html" | "markdown" = "markdown"): JSONContent[] {
  editor = createTestEditor(content, contentType)
  return editor.getJSON().content ?? []
}

const video = (src: string): JSONContent => ({ type: "video", attrs: { src } })

const PLAYER = "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"

describe("video embeds", () => {
  it.each([
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", PLAYER],
    ["https://m.youtube.com/watch?v=dQw4w9WgXcQ&list=PL1&index=2", PLAYER],
    ["https://youtu.be/dQw4w9WgXcQ?si=abc", PLAYER],
    ["https://youtu.be/dQw4w9WgXcQ?t=90", `${PLAYER}?start=90`],
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m30s", `${PLAYER}?start=90`],
    ["https://www.youtube.com/shorts/dQw4w9WgXcQ", PLAYER],
    ["https://www.youtube.com/live/dQw4w9WgXcQ", PLAYER],
    ["https://vimeo.com/76979871", "https://player.vimeo.com/video/76979871"],
    ["https://vimeo.com/76979871/8272103f6e", "https://player.vimeo.com/video/76979871?h=8272103f6e"],
    ["https://vimeo.com/channels/staffpicks/76979871", "https://player.vimeo.com/video/76979871"],
    ["https://vimeo.com/groups/shortfilms/videos/76979871#t=1m5s", "https://player.vimeo.com/video/76979871#t=65s"],
    [
      "https://www.bilibili.com/video/BV1GJ411x7h7/?spm_id_from=333&p=2&t=30",
      "https://player.bilibili.com/player.html?bvid=BV1GJ411x7h7&p=2&t=30&autoplay=0",
    ],
    ["https://m.bilibili.com/video/av170001", "https://player.bilibili.com/player.html?aid=170001&autoplay=0"],
  ])("plays %s in the player of its site", (link, player) => {
    expect(getVideoEmbed(link)?.url).toBe(player)
    expect(getVideoSource(` ${link} `)).toBe(player)
  })

  it.each([
    "https://www.youtube.com/embed/dQw4w9WgXcQ?si=abc&start=10",
    "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    "https://player.vimeo.com/video/76979871?h=8272103f6e",
    "//player.bilibili.com/player.html?isOutside=true&bvid=BV1GJ411x7h7&p=1",
  ])("keeps the URL of a player: %s", (player) => {
    expect(getVideoEmbed(player)?.url).toBe(player)
  })

  it("names the site", () => {
    expect(getVideoEmbed("https://youtu.be/dQw4w9WgXcQ")?.provider).toBe("YouTube")
    expect(getVideoEmbed("https://vimeo.com/76979871")?.provider).toBe("Vimeo")
    expect(getVideoEmbed("https://www.bilibili.com/video/BV1GJ411x7h7")?.provider).toBe("Bilibili")
  })

  it.each([
    "https://example.com/clip.mp4",
    "clips/demo.webm",
    "https://www.youtube.com/watch?v=short",
    "https://www.youtube.com/@channel",
    "https://vimeo.com/user123",
    "https://www.bilibili.com/video/bv1gj411x7h7",
    "https://youtube.com.example.com/watch?v=dQw4w9WgXcQ",
    "javascript:alert(1)//player.vimeo.com/video/1",
    "ftp://player.vimeo.com/video/76979871",
  ])("leaves other URLs to the player of the browser: %s", (src) => {
    expect(getVideoEmbed(src)).toBeNull()
    expect(getVideoSource(src)).toBe(src)
  })
})

describe("video", () => {
  describe("HTML", () => {
    it("reads videos and their sources", () => {
      expect(
        load(
          '<video src="a.mp4" controls></video><video><source src="b.webm" type="video/webm"></video><video src="c.mp4">Not supported</video>',
          "html",
        ),
      ).toEqual([
        video("a.mp4"),
        video("b.webm"),
        { type: "paragraph", content: [{ type: "text", text: "Not supported" }] },
      ])
    })

    it("only reads the players of supported sites", () => {
      expect(
        load(`<iframe src="${PLAYER}" allowfullscreen></iframe><iframe src="https://example.com"></iframe>`, "html"),
      ).toEqual([video(PLAYER)])
    })

    it("pastes the embed code of a site", () => {
      editor = createTestEditor("<p>Intro</p>")
      editor.commands.setTextSelection(6)
      editor.view.pasteHTML(
        '<iframe width="560" height="315" src="https://www.youtube.com/embed/dQw4w9WgXcQ?si=x" title="YouTube video player" frameborder="0" allowfullscreen></iframe>',
      )
      expect(editor.getJSON().content?.map((node) => node.type)).toContain("video")
      expect(JSON.stringify(editor.getJSON())).toContain('"src":"https://www.youtube.com/embed/dQw4w9WgXcQ?si=x"')
    })

    it("writes video files with the controls of the browser and other videos in their player", () => {
      editor = createTestEditor({
        type: "doc",
        content: [video("a.mp4"), video("https://youtu.be/dQw4w9WgXcQ")],
      })
      expect(editor.getHTML()).toBe(
        `<video src="a.mp4" controls=""></video><iframe src="${PLAYER}" allowfullscreen=""></iframe>`,
      )
    })
  })

  describe("Markdown", () => {
    it("reads a video alone in a paragraph as a video", () => {
      expect(load('Intro\n\n<video src="a.mp4" controls></video>\n\n> <video src="b.mp4"></video>')).toEqual([
        { type: "paragraph", content: [{ type: "text", text: "Intro" }] },
        video("a.mp4"),
        { type: "blockquote", content: [video("b.mp4")] },
      ])
    })

    it("reads players of supported sites", () => {
      expect(load(`<iframe src="${PLAYER}" allowfullscreen></iframe>`)).toEqual([video(PLAYER)])
    })

    it("keeps HTML that it cannot represent as source", () => {
      const sources = [
        '<video src="a.mp4" controls autoplay loop></video>',
        '<video controls>\n  <source src="a.mp4" type="video/mp4">\n</video>',
        '<video src="a.mp4" controls>Your browser does not play videos.</video>',
        `<iframe width="560" height="315" src="${PLAYER}" allowfullscreen></iframe>`,
        '<iframe src="https://example.com/player"></iframe>',
      ]
      for (const source of sources) {
        expect(JSON.stringify(load(source)), source).not.toContain('"video"')
        expect(editor?.getMarkdown()).toBe(source)
      }
    })

    it("keeps videos inside of text as inline source", () => {
      const [paragraph] = load('A clip: <video src="a.mp4" controls></video>')
      expect(paragraph?.content?.map((node) => node.type)).toEqual(["text", "rawInline"])
    })

    it("keeps the text of list items", () => {
      const [list] = load('- <video src="a.mp4" controls></video>\n\n  <video src="b.mp4" controls></video>')
      expect(list?.content?.[0]?.content?.map((node) => node.type)).toEqual(["paragraph", "video"])
    })

    it("writes video files and players as HTML, which it reads back", () => {
      editor = createTestEditor({
        type: "doc",
        content: [
          video("clips/my clip.mp4"),
          video('a"b.mp4'),
          video("https://vimeo.com/76979871"),
          { type: "blockquote", content: [video("c.mp4")] },
        ],
      })
      const markdown = editor.getMarkdown()
      expect(markdown).toBe(
        [
          '<video src="clips/my clip.mp4" controls></video>',
          '<video src="a&quot;b.mp4" controls></video>',
          '<iframe src="https://player.vimeo.com/video/76979871" allowfullscreen></iframe>',
          '> <video src="c.mp4" controls></video>',
        ].join("\n\n"),
      )
      expect(load(markdown)).toEqual([
        video("clips/my clip.mp4"),
        video('a"b.mp4'),
        video("https://player.vimeo.com/video/76979871"),
        { type: "blockquote", content: [video("c.mp4")] },
      ])
    })

    it("writes unchanged videos verbatim", () => {
      const source =
        'Intro\n\n<video controls src="a.mp4"></video>\n\n<iframe src="https://youtu.be/dQw4w9WgXcQ" allowfullscreen></iframe>\n'
      editor = createMarkdownEditor(source, { features: { video: true } })
      expect(editor.getJSON().content?.map((node) => node.type)).toEqual(["paragraph", "video", "video"])
      editor.commands.insertContentAt(6, " text")
      expect(editor.getMarkdown()).toBe(source.replace("Intro", "Intro text"))
    })

    it("keeps videos as source without videos", () => {
      const source = '<video src="a.mp4" controls></video>'
      editor = createTestEditor(source, "markdown", { features: markdownFeatures })
      expect(editor.getJSON().content?.[0]?.content?.[0]).toMatchObject({ type: "rawInline", attrs: { source } })
      expect(editor.getMarkdown()).toBe(source)
    })
  })

  describe("view", () => {
    const player = (instance: Editor) => instance.view.dom.querySelector('[data-type="video"]')?.firstElementChild

    it("plays video files with the controls of the browser", () => {
      editor = createTestEditor('<video src="a.mp4"></video>', "html")
      const element = player(editor) as HTMLVideoElement
      expect(element.tagName).toBe("VIDEO")
      expect(element.controls).toBe(true)
      expect(element.getAttribute("src")).toBe("a.mp4")
    })

    it("plays the videos of supported sites in their player", () => {
      editor = createTestEditor({ type: "doc", content: [video("https://youtu.be/dQw4w9WgXcQ")] })
      const element = player(editor) as HTMLIFrameElement
      expect(element.tagName).toBe("IFRAME")
      expect(element.getAttribute("src")).toBe(PLAYER)
      expect(element.title).toBe("YouTube")
      expect(element.allowFullscreen).toBe(true)
    })

    it("switches the player when the source changes", () => {
      editor = createTestEditor({ type: "doc", content: [video("a.mp4")] })
      const instance = editor
      instance.commands.command(({ tr }) => {
        tr.setNodeAttribute(0, "src", "https://vimeo.com/76979871")
        return true
      })
      expect(player(instance)?.tagName).toBe("IFRAME")
      instance.commands.undo()
      expect(player(instance)?.tagName).toBe("VIDEO")
      expect(player(instance)?.getAttribute("src")).toBe("a.mp4")
    })

    it("resolves the source of video files", async () => {
      editor = createTestEditor({ type: "doc", content: [video("clips/a.mp4")] }, "json", {
        resolveVideoUrl: async (src) => `https://cdn.example.com/${src}`,
      })
      const instance = editor
      await vi.waitFor(() => expect(player(instance)?.getAttribute("src")).toBe("https://cdn.example.com/clips/a.mp4"))
      expect(instance.getHTML()).toContain('src="clips/a.mp4"')
    })
  })
})
