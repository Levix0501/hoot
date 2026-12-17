/**
 * The pictures and videos of issues' descriptions. Hoot keeps them in a
 * folder of its own, by names it gives them (see `issueMediaName`), and a
 * description refers to one as `hoot-media:<name>`: in a picture, as
 * `![…](hoot-media:<name>)`, and in a video, as
 * `<video src="hoot-media:<name>" controls></video>`. An agent is given the
 * path of a copy instead, which it can open (see `withMediaPaths`).
 */

import { parseRemoteId } from './remote'

/** What a description's references to its pictures and videos start with, and the scheme the window shows them by. */
export const ISSUE_MEDIA_SCHEME = 'hoot-media'

/** The files kept, by their types, and the extension each is kept with. */
const EXTENSIONS: Readonly<Record<string, string>> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/svg+xml': 'svg',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/ogg': 'ogv',
  'video/quicktime': 'mov',
}

/** The types of the files kept, by their extensions. */
const TYPES: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(EXTENSIONS).map(([type, extension]) => [extension, type]),
)

/** What keeping a picture or a video gave: what a description refers to it with; or why it was not kept. */
export type AddIssueMediaResult =
  | { kind: 'added'; reference: string }
  | { kind: 'error'; message: string }

/** How many hexadecimal digits the random part of a name has. */
const NAME_DIGITS = 24

/** A name Hoot gives a file it keeps: random digits, then the extension of its type. */
const NAME = `[0-9a-f]{${NAME_DIGITS}}\\.(?:${Object.values(EXTENSIONS).join('|')})`

const WHOLE_NAME = new RegExp(`^${NAME}$`)

/** Where a name ends: not inside a longer name, though a sentence's full stop can follow it. */
const NAME_END = String.raw`(?![\w-]|\.[\w-])`

/** A reference to a file kept, wherever it is in a description. */
const REFERENCE = new RegExp(`${ISSUE_MEDIA_SCHEME}:(${NAME})${NAME_END}`, 'g')

/**
 * The extension a file of this type is kept with; `null` for a type Hoot does
 * not keep: what the window cannot show, or not a picture or a video.
 */
export function issueMediaExtension(type: string): string | null {
  return EXTENSIONS[type.toLowerCase()] ?? null
}

/** The type of a file kept under this name, which says how it is shown. */
export function issueMediaType(name: string): string {
  return TYPES[name.slice(name.lastIndexOf('.') + 1)] ?? 'application/octet-stream'
}

/** A name for a file of this type: `random` (hexadecimal digits) and the type's extension. */
export function issueMediaName(random: string, extension: string): string {
  return `${random.slice(0, NAME_DIGITS)}.${extension}`
}

/** How many random bytes a name takes (see `issueMediaName`). */
export const ISSUE_MEDIA_NAME_BYTES = NAME_DIGITS / 2

/** Whether `name` is one Hoot gives a file it keeps, and nothing that could leave its folder. */
export function isIssueMediaName(name: string): boolean {
  return WHOLE_NAME.test(name)
}

/** What a description refers to the file kept under `name` with. */
export function issueMediaReference(name: string): string {
  return `${ISSUE_MEDIA_SCHEME}:${name}`
}

/** The name of the file a reference refers to; `null` for anything else. */
export function issueMediaNameOf(reference: string): string | null {
  const prefix = `${ISSUE_MEDIA_SCHEME}:`
  if (!reference.startsWith(prefix)) return null
  const name = reference.slice(prefix.length)
  return isIssueMediaName(name) ? name : null
}

/** The host of the window's addresses of the files this computer keeps (see `issueMediaUrl`). */
const LOCAL_HOST = 'local'

/**
 * The window's address of the file kept under `name` by the computer of an
 * issue or a project, by its id (see `remoteId`), or by this computer for
 * `null`: `hoot-media://local/<name>` for this computer's, and
 * `hoot-media://c<slot>/<name>` for another's. A host is not all digits,
 * which an address would read as an IP address.
 */
export function issueMediaUrl(placeId: number | null, name: string): string {
  const remote = placeId === null ? null : parseRemoteId(placeId)
  return `${ISSUE_MEDIA_SCHEME}://${remote === null ? LOCAL_HOST : `c${remote.slot}`}/${name}`
}

/**
 * The computer whose file an address `issueMediaUrl` made is of, by its
 * host: `null` for this one, the slot of another, and `undefined` for any
 * other host.
 */
export function issueMediaUrlSlot(host: string): number | null | undefined {
  if (host === LOCAL_HOST) return null
  const slot = /^c(\d{1,7})$/.exec(host)?.[1]
  return slot === undefined ? undefined : Number(slot)
}

/** The names of the files a description refers to, each once, in the order they first come. */
export function issueMediaNames(markdown: string): string[] {
  return [...new Set(Array.from(markdown.matchAll(REFERENCE), (match) => match[1]!))]
}

/** A description that refers to each file `names` has another name for by that name. */
export function withMediaRenamed(markdown: string, names: ReadonlyMap<string, string>): string {
  return markdown.replace(REFERENCE, (reference, name: string) => {
    const renamed = names.get(name)
    return renamed === undefined ? reference : issueMediaReference(renamed)
  })
}

/** Escapes a value for a quoted HTML attribute, in either quotes. */
function escapeAttribute(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
    .replaceAll('<', '&lt;')
}

/** The folders of `.hoot/tmp/media` an agent is given copies in (see `withMediaPaths`), on any system. */
const GIVEN = String.raw`\.hoot[\\/]tmp[\\/]media[\\/]`

/**
 * A given copy's path: in angle brackets or in quotes, whole; or bare, where
 * a path can start (after a space, a bracket or a backtick, from a drive,
 * `/`, `\\`, `~` or `.`), up to the first space. A bare path with spaces is
 * not taken, rather than a part of it.
 */
const GIVEN_PATH = new RegExp(
  String.raw`<(?:[^<>\n]*[\\/])?${GIVEN}(${NAME})>` +
    String.raw`|(["'])(?:[^"'\n]*[\\/])?${GIVEN}(${NAME})\2` +
    String.raw`|(?<![^\s(\[\x60])(?:(?:[A-Za-z]:|\\\\|[/~.])[^\s<>"'()]*[\\/])?${GIVEN}(${NAME})${NAME_END}`,
  'g',
)

/** The names of the files whose given copies' paths a description has (see `withMediaReferences`), each once. */
export function givenMediaNames(markdown: string): string[] {
  return [
    ...new Set(
      Array.from(markdown.matchAll(GIVEN_PATH), (match) => (match[1] ?? match[3] ?? match[4])!),
    ),
  ]
}

/**
 * A description an agent wrote with the paths of the copies it was given (see
 * `withMediaPaths`) in it, with the reference to each file `isKept` says Hoot
 * keeps in place of the path: so that a description an agent writes from the
 * one it was given shows its pictures and videos as that one does.
 */
export function withMediaReferences(markdown: string, isKept: (name: string) => boolean): string {
  return markdown.replace(
    GIVEN_PATH,
    (found, bracketed?: string, quote?: string, quoted?: string, bare?: string) => {
      const name = bracketed ?? quoted ?? bare!
      if (!isKept(name)) return found
      const reference = issueMediaReference(name)
      return quote === undefined ? reference : `${quote}${reference}${quote}`
    },
  )
}

/**
 * A description with each reference to a file kept in place of the path
 * `pathOf` gives for its name, written as where it stands needs it: the
 * destination of a Markdown link or picture in angle brackets when the path
 * has spaces, brackets or quotes of its own, and the `src` of a video with
 * the characters of an HTML attribute escaped, so that `withMediaReferences`
 * takes it whole. A reference `pathOf` gives no path for stays as it is.
 */
export function withMediaPaths(markdown: string, pathOf: (name: string) => string | null): string {
  return markdown.replace(REFERENCE, (reference, name: string, offset: number) => {
    const path = pathOf(name)
    if (path === null) return reference
    const before = markdown.slice(Math.max(0, offset - 6), offset)
    if (before.endsWith('src="') || before.endsWith("src='")) return escapeAttribute(path)
    if (before.endsWith('](') && /[\s()<>"']/.test(path)) return `<${path}>`
    return path
  })
}
