/**
 * Turns the `src` stored in the document into a URL the browser can load, for
 * example a signed URL or a path relative to the edited file.
 */
export type ResolveMediaUrl = (src: string) => string | Promise<string>

export interface SourceLoader {
  /** Loads a stored `src` into the element, resolving it first. */
  load(src: unknown): void
  /** Ignores the resolution in progress, for example when the element is removed. */
  cancel(): void
}

/**
 * Loads the stored `src` of an image or a video into its element, resolved
 * with the resolver that `getResolver` returns (read on every load, as it can
 * change). `onSettled` is called when the element is left without a source.
 */
export function createSourceLoader(
  element: HTMLImageElement | HTMLVideoElement,
  getResolver: () => ResolveMediaUrl | undefined,
  onSettled: () => void = () => {},
): SourceLoader {
  const kind = element instanceof HTMLVideoElement ? "video" : "image"
  let current: string | null = null
  let request = 0

  const fail = (error: unknown) => {
    console.error(`[notra-editor] Failed to resolve the ${kind} URL:`, error)
    element.removeAttribute("src")
    onSettled()
  }

  return {
    load(src) {
      const value = typeof src === "string" && src !== "" ? src : null
      if (value === current) {
        return
      }
      current = value
      const id = ++request

      if (!value) {
        element.removeAttribute("src")
        onSettled()
        return
      }

      const resolve = getResolver()
      let url: string | Promise<string>
      try {
        url = resolve ? resolve(value) : value
      } catch (error) {
        fail(error)
        return
      }

      if (typeof url === "string") {
        if (element.getAttribute("src") !== url) element.src = url
        return
      }

      element.removeAttribute("src")
      url.then(
        (resolved) => {
          if (id === request) element.src = resolved
        },
        (error: unknown) => {
          if (id === request) fail(error)
        },
      )
    },
    cancel() {
      request += 1
    },
  }
}

/** Escapes a value for a double-quoted HTML attribute. */
export function escapeAttribute(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;")
}
