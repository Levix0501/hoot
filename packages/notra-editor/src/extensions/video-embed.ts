/** Permissions of embedded players, as in the embed code of YouTube. */
export const PLAYER_PERMISSIONS =
  "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"

/** A video of a site that is played in the embedded player of the site. */
export interface VideoEmbed {
  /** The name of the site, such as `YouTube`. */
  provider: string
  /** The URL of the embedded player. */
  url: string
}

interface Provider {
  name: string
  /**
   * Returns the URL of the player for a URL of the site, or `true` when the
   * URL already is the URL of a player, which is then kept as it is.
   */
  match(url: URL): string | true | null
}

/** Seconds of a start time such as `90`, `90s` or `1h2m3s`. */
function parseTime(value: string | null): number | null {
  if (!value) {
    return null
  }
  const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(value)
  if (!match || !(match[1] || match[2] || match[3])) {
    return null
  }
  const seconds = Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0)
  return seconds > 0 ? seconds : null
}

const youtube: Provider = {
  name: "YouTube",
  match(url) {
    const host = url.hostname.replace(/^(?:www|m|music)\./, "")
    const [first = "", second = ""] = url.pathname.split("/").slice(1)
    let id: string | null = null
    if (host === "youtu.be") {
      id = first
    } else if (host === "youtube.com" || host === "youtube-nocookie.com") {
      if (first === "embed") return /^[\w-]+$/.test(second) ? true : null
      id = first === "watch" ? url.searchParams.get("v") : ["shorts", "live", "v"].includes(first) ? second : null
    }
    if (!id || !/^[\w-]{11}$/.test(id)) {
      return null
    }
    const start = parseTime(url.searchParams.get("t") ?? url.searchParams.get("start"))
    // Without cookies until the video is played.
    return `https://www.youtube-nocookie.com/embed/${id}${start ? `?start=${start}` : ""}`
  },
}

const vimeo: Provider = {
  name: "Vimeo",
  match(url) {
    const host = url.hostname.replace(/^www\./, "")
    const parts = url.pathname.split("/").filter(Boolean)
    if (host === "player.vimeo.com") {
      return parts[0] === "video" && /^\d+$/.test(parts[1] ?? "") ? true : null
    }
    if (host !== "vimeo.com") {
      return null
    }
    // `vimeo.com/ID` (with the hash of an unlisted video), `vimeo.com/channels/NAME/ID`,
    // `vimeo.com/groups/NAME/videos/ID` and `vimeo.com/showcase/ID/video/ID`.
    let index = 0
    if (parts[0] === "channels") {
      index = 2
    } else if (!/^\d+$/.test(parts[0] ?? "")) {
      index = parts.findIndex((part) => part === "video" || part === "videos") + 1
    }
    const id = parts[index]
    if (!id || !/^\d+$/.test(id)) {
      return null
    }
    const hash = index === 0 && /^[\da-f]+$/i.test(parts[1] ?? "") ? parts[1] : url.searchParams.get("h")
    const start = parseTime(/^#t=(.+)$/.exec(url.hash)?.[1] ?? null)
    return `https://player.vimeo.com/video/${id}${hash ? `?h=${hash}` : ""}${start ? `#t=${start}s` : ""}`
  },
}

const bilibili: Provider = {
  name: "Bilibili",
  match(url) {
    const host = url.hostname.replace(/^(?:www|m)\./, "")
    if (host === "player.bilibili.com") {
      const { searchParams } = url
      return url.pathname === "/player.html" && (searchParams.has("bvid") || searchParams.has("aid")) ? true : null
    }
    const match = host === "bilibili.com" ? /^\/video\/(?:(BV[\dA-Za-z]{10})|av(\d+))\/?$/.exec(url.pathname) : null
    if (!match) {
      return null
    }
    const params = new URLSearchParams(match[1] ? { bvid: match[1] } : { aid: match[2] ?? "" })
    const page = url.searchParams.get("p")
    if (page && /^\d+$/.test(page)) params.set("p", page)
    const start = parseTime(url.searchParams.get("t"))
    if (start) params.set("t", String(start))
    // The player starts playing on its own otherwise.
    params.set("autoplay", "0")
    return `https://player.bilibili.com/player.html?${params}`
  },
}

const PROVIDERS: readonly Provider[] = [youtube, vimeo, bilibili]

function parseUrl(value: string): URL | null {
  try {
    // Embed codes often use URLs without a scheme (`//player.bilibili.com/…`).
    const url = new URL(value.startsWith("//") ? `https:${value}` : value)
    return url.protocol === "https:" || url.protocol === "http:" ? url : null
  } catch {
    return null
  }
}

/**
 * Returns the embedded player of a video on YouTube, Vimeo or Bilibili, from
 * the URL of the video page, its share link or the URL of the player, which
 * is kept as it is. Returns `null` for other URLs, such as those of video files.
 */
export function getVideoEmbed(src: string): VideoEmbed | null {
  const value = src.trim()
  const url = parseUrl(value)
  if (!url) {
    return null
  }
  for (const provider of PROVIDERS) {
    const player = provider.match(url)
    if (player) {
      return { provider: provider.name, url: player === true ? value : player }
    }
  }
  return null
}

/**
 * The `src` to store for a video link: the URL of the embedded player for a
 * video page on YouTube, Vimeo or Bilibili, and the link itself otherwise.
 */
export function getVideoSource(link: string): string {
  return getVideoEmbed(link)?.url ?? link.trim()
}
