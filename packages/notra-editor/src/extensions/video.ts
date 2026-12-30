import { mergeAttributes, Node } from "@tiptap/core"

import { createSourceLoader, escapeAttribute, type ResolveMediaUrl, type SourceLoader } from "./media-source"
import { getVideoEmbed, PLAYER_PERMISSIONS } from "./video-embed"

/**
 * Turns the `src` of a video file stored in the document into a URL the
 * browser can load, for example a signed URL or a path relative to the
 * edited file. The stored `src` is not changed.
 */
export type ResolveVideoUrl = ResolveMediaUrl

export const VIDEO_MIME_TYPES = ["video/mp4", "video/webm", "video/ogg", "video/quicktime"] as const

/**
 * Reads the `src` of a video or of an embedded player. Elements with content,
 * such as the text of a `<video>` for browsers that cannot play it, are not
 * read: the content would be lost.
 */
function readSource(element: HTMLElement, isEmbed: boolean): { src: string } | false {
  const fallback = isEmbed ? null : element.querySelector("source[src]")?.getAttribute("src")
  const src = element.getAttribute("src") ?? fallback
  if (!src || element.textContent?.trim()) {
    return false
  }
  return !isEmbed || getVideoEmbed(src) ? { src } : false
}

export interface VideoOptions {
  HTMLAttributes: Record<string, unknown>
}

/**
 * A video: a video file played with the controls of the browser, or a video
 * of YouTube, Vimeo or Bilibili played in the embedded player of the site.
 * Only the players of these sites are embedded: any other `src` is a file.
 *
 * In HTML and Markdown, video files are `<video src="…" controls>` and the
 * other videos are `<iframe src="…" allowfullscreen>` with the URL of the
 * player. The node view resolves the `src` of video files with the
 * `resolveVideoUrl` handler before playing them.
 */
export const Video = Node.create<VideoOptions>({
  name: "video",

  group: "block",

  atom: true,

  // Dragging would start in the controls of the player: blocks are moved with the block handle.
  draggable: false,

  addOptions() {
    return { HTMLAttributes: {} }
  },

  addAttributes() {
    return {
      src: { default: null },
    }
  },

  parseHTML() {
    const video = (element: HTMLElement) => readSource(element, false)
    const embed = (element: HTMLElement) => readSource(element, true)
    return [
      // Videos are written with `controls` and players with `allowfullscreen`. Rules
      // that select on them keep them when HTML in Markdown is read (see `canRepresentHtml`).
      { tag: "video[controls]", getAttrs: video },
      { tag: "iframe[allowfullscreen]", getAttrs: embed },
      { tag: "video", getAttrs: video },
      { tag: "iframe", getAttrs: embed },
    ]
  },

  renderHTML({ node, HTMLAttributes }) {
    const attributes = mergeAttributes(this.options.HTMLAttributes, HTMLAttributes)
    const embed = getVideoEmbed(String(node.attrs.src ?? ""))
    return embed
      ? ["iframe", { ...attributes, src: embed.url, allowfullscreen: "" }]
      : ["video", { ...attributes, controls: "" }]
  },

  renderMarkdown(node) {
    const src = String(node.attrs?.src ?? "")
    const embed = getVideoEmbed(src)
    return embed
      ? `<iframe src="${escapeAttribute(embed.url)}" allowfullscreen></iframe>`
      : `<video src="${escapeAttribute(src)}" controls></video>`
  },

  addNodeView() {
    if (typeof document === "undefined") {
      return null
    }

    return ({ node, editor }) => {
      const dom = document.createElement("div")
      dom.dataset.type = "video"
      let player: HTMLVideoElement | HTMLIFrameElement | null = null
      let source: SourceLoader | null = null

      const showVideo = (src: string) => {
        if (!(player instanceof HTMLVideoElement)) {
          const video = document.createElement("video")
          video.controls = true
          video.preload = "metadata"
          source = createSourceLoader(video, () => editor.storage.notra?.resolveVideoUrl)
          player = video
          dom.replaceChildren(video)
        }
        source?.load(src)
      }

      const showEmbed = (url: string, provider: string) => {
        if (!(player instanceof HTMLIFrameElement)) {
          source?.cancel()
          source = null
          const iframe = document.createElement("iframe")
          iframe.allow = PLAYER_PERMISSIONS
          iframe.allowFullscreen = true
          // Players such as YouTube's need the origin of the page.
          iframe.referrerPolicy = "strict-origin-when-cross-origin"
          iframe.loading = "lazy"
          player = iframe
          dom.replaceChildren(iframe)
        }
        player.title = provider
        if (player.getAttribute("src") !== url) player.src = url
      }

      const render = (src: string) => {
        const embed = getVideoEmbed(src)
        if (embed) {
          showEmbed(embed.url, embed.provider)
        } else {
          showVideo(src)
        }
      }

      render(String(node.attrs.src ?? ""))

      return {
        dom,
        update: (updated) => {
          if (updated.type !== node.type) {
            return false
          }
          render(String(updated.attrs.src ?? ""))
          return true
        },
        // The player handles its own events, so that its controls work.
        stopEvent: (event) => player?.contains(event.target as globalThis.Node | null) ?? false,
        destroy: () => source?.cancel(),
      }
    }
  },
})
