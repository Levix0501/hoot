/** The protocols of links that are rendered: those of Tiptap's link extension. */
const LINK_PROTOCOLS = ["http", "https", "ftp", "ftps", "mailto", "tel", "callto", "sms", "cid", "xmpp"]

/** Images and videos can also be embedded (`data:`) or created in the browser (`blob:`). */
const MEDIA_PROTOCOLS = [...LINK_PROTOCOLS, "data", "blob"]

/**
 * Whether a character is whitespace or a control character, which browsers
 * ignore in a scheme (`java\nscript:`). The characters of Tiptap's link extension.
 */
function isIgnored(character: string): boolean {
  const code = character.charCodeAt(0)
  return (
    code <= 0x20 ||
    code === 0xa0 ||
    code === 0x1680 ||
    code === 0x180e ||
    (code >= 0x2000 && code <= 0x2029) ||
    code === 0x205f ||
    code === 0x3000
  )
}

function removeIgnored(url: string): string {
  return Array.from(url)
    .filter((character) => !isIgnored(character))
    .join("")
}

/**
 * Matches URLs with one of `protocols`, and URLs without a scheme (relative
 * URLs, `#anchor`, `example.com/page`), like `isAllowedUri` of Tiptap's link
 * extension, which the editor uses.
 */
function createUrlPattern(protocols: readonly string[]): RegExp {
  return new RegExp(`^(?:(?:${protocols.join("|")}):|[^a-z]|[a-z0-9+.\\-]+(?:[^a-z+.\\-:]|$))`, "i")
}

const LINK_PATTERN = createUrlPattern(LINK_PROTOCOLS)
const MEDIA_PATTERN = createUrlPattern(MEDIA_PROTOCOLS)

/** Whether `href` can be the target of a rendered link: not `javascript:` or another unknown scheme. */
export function isAllowedLink(href: string): boolean {
  return href !== "" && LINK_PATTERN.test(removeIgnored(href))
}

/** Whether `src` can be the source of an image or a video. */
export function isAllowedMediaSource(src: string): boolean {
  return src !== "" && MEDIA_PATTERN.test(removeIgnored(src))
}
