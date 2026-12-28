/**
 * The pictures of a chat view's messages, which name them after their text,
 * by their paths, as Claude Code reads them there.
 */
import { issueMediaPathType } from './issue-media'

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
