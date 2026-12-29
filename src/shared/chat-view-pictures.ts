/**
 * The pictures of a chat view: those of the user's messages, which name them
 * after their text, by their paths, as Claude Code reads them there, and
 * those the agent's tools gave back, which go by their calls.
 */
import { ISSUE_MEDIA_SCHEME, issueMediaPathType } from './issue-media'

/** Whether an agent looks at the file at `path`, a whole path, as a picture where a message names it (see `withPictures`). */
export function isChatPicture(path: string): boolean {
  return (
    /\.(?:png|jpe?g|gif|webp)$/i.test(path) &&
    !path.includes('"') &&
    issueMediaPathType(path) !== null
  )
}

/**
 * A message with pictures the agent is to look at (see `isChatPicture`),
 * named after its text: `@/me/shot.png`, in quotes where the path has a
 * space.
 */
export function withPictures(text: string, pictures: readonly string[]): string {
  const names = pictures.map((path) => (/\s/.test(path) ? `@"${path}"` : `@${path}`))
  return [...(text === '' ? [] : [text]), ...names].join(' ')
}

/** A file a message names at its end. */
const LAST_NAMED = /(?:^|\s)@(?:"([^"\n]+)"|([^\s"]+))$/

/** The pictures a message names after its text (see `withPictures`), and its text without them. */
export function picturesOf(message: string): { text: string; pictures: string[] } {
  const pictures: string[] = []
  let text = message
  for (;;) {
    const named = LAST_NAMED.exec(text)
    const path = named?.[1] ?? named?.[2] ?? ''
    if (named === null || !isChatPicture(path)) return { text, pictures }
    pictures.unshift(path)
    text = text.slice(0, named.index)
  }
}

/** A picture a tool gave back: the one at `index` of those that came of a call of it, by the call's id. */
export interface ToolPicture {
  sessionId: string
  call: string
  index: number
}

/** The host of the window's addresses of the pictures tools gave back; those of issues have others (see `issueMediaUrl`). */
const TOOL_PICTURES_HOST = 'chat'

/** The window's address of a picture a tool gave back, which its session's agent is asked for (see `SessionChats`). */
export function toolPictureUrl({ sessionId, call, index }: ToolPicture): string {
  const path = [sessionId, call, String(index)].map(encodeURIComponent).join('/')
  return `${ISSUE_MEDIA_SCHEME}://${TOOL_PICTURES_HOST}/${path}`
}

/** The picture an address `toolPictureUrl` made is of; `null` for any other address. */
export function toolPictureOf(address: string): ToolPicture | null {
  const { hostname, pathname } = new URL(address)
  if (hostname !== TOOL_PICTURES_HOST) return null
  const [, sessionId, call, index] = /^\/([^/]+)\/([^/]+)\/(\d+)$/.exec(pathname) ?? []
  if (sessionId === undefined || call === undefined) return null
  try {
    return {
      sessionId: decodeURIComponent(sessionId),
      call: decodeURIComponent(call),
      index: Number(index),
    }
  } catch {
    return null
  }
}
