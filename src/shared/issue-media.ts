/**
 * The pictures and videos of issues' descriptions. A file dropped or picked
 * into a description is not copied: the description shows it where it is,
 * by its path on the computer of the issue (see `issueMediaPathType`), as
 * `![…](/Users/me/Desktop/shot.png)` in a picture and as
 * `<video src="/Users/me/Desktop/clip.mov" controls></video>` in a video.
 * One that is in no file there, as a picture pasted from the clipboard or
 * one sent from another computer, Hoot keeps in a folder of its own, by a
 * name it gives it (see `issueMediaName`), and a description refers to it
 * as `hoot-media:<name>`; an agent is given the path of that file instead,
 * which it can open (see `withMediaPaths`).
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

/**
 * The types of pictures and videos by the extensions of their names: those
 * of the files kept, and others files of those types go by.
 */
const TYPES: Readonly<Record<string, string>> = {
  ...Object.fromEntries(Object.entries(EXTENSIONS).map(([type, extension]) => [extension, type])),
  jpeg: 'image/jpeg',
  jpe: 'image/jpeg',
  jfif: 'image/jpeg',
  ogg: 'video/ogg',
  m4v: 'video/mp4',
}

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

/**
 * The type of a picture or a video by the extension of the name of the file
 * kept, or of its path or reference, in any case, which says how it is
 * shown; `application/octet-stream` for anything else.
 */
export function issueMediaType(file: string): string {
  return TYPES[file.slice(file.lastIndexOf('.') + 1).toLowerCase()] ?? 'application/octet-stream'
}

/** Whether `path` is a whole path on some computer: from `/`, from a drive, or of a share of Windows'. */
const isAbsolutePath = (path: string): boolean =>
  /^\/(?!\/)/.test(path) || /^[A-Za-z]:[\\/]/.test(path) || /^\\\\[^\\]/.test(path)

/**
 * The type of the picture or the video a description shows from `path`, a
 * file's whole path on the computer of the issue; `null` for anything else:
 * a path that is not whole, or a file the window does not show.
 */
export function issueMediaPathType(path: string): string | null {
  if (!isAbsolutePath(path) || /[\n\0]/.test(path)) return null
  const type = issueMediaType(path)
  return issueMediaExtension(type) === null ? null : type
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

/** What the path of the window's address of a file by its path starts with (see `issueMediaUrl`). */
const PATH_PART = 'path/'

/**
 * The window's address of a picture or a video on the computer of an issue
 * or a project, by its id (see `remoteId`), or on this computer for `null`:
 * `file` is the name of the file kept there, or the file's path there (see
 * `issueMediaPathType`). It is `hoot-media://local/<name>` for this
 * computer's, `hoot-media://c<slot>/<name>` for another's, and
 * `…/path/<path, encoded>` by a path. A host is not all digits, which an
 * address would read as an IP address.
 */
export function issueMediaUrl(placeId: number | null, file: string): string {
  const remote = placeId === null ? null : parseRemoteId(placeId)
  const host = remote === null ? LOCAL_HOST : `c${remote.slot}`
  const part = isIssueMediaName(file) ? file : `${PATH_PART}${encodeURIComponent(file)}`
  return `${ISSUE_MEDIA_SCHEME}://${host}/${part}`
}

/**
 * The file the path of an address `issueMediaUrl` made is of: the name of a
 * file kept, or the path of a picture or a video; `null` for anything else.
 */
export function issueMediaFileOf(pathname: string): string | null {
  const part = pathname.startsWith('/') ? pathname.slice(1) : pathname
  if (isIssueMediaName(part)) return part
  if (!part.startsWith(PATH_PART)) return null
  let path: string
  try {
    path = decodeURIComponent(part.slice(PATH_PART.length))
  } catch {
    return null
  }
  return issueMediaPathType(path) === null ? null : path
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

/** Whether parentheses in `text` close as they open, as a Markdown destination outside angle brackets needs. */
function hasBalancedParentheses(text: string): boolean {
  let depth = 0
  for (const character of text) {
    if (character === '(') depth += 1
    if (character === ')' && --depth < 0) return false
  }
  return depth === 0
}

/**
 * `target` as the destination of a Markdown picture, as notra-editor writes
 * one: in angle brackets where it has spaces, angle brackets or parentheses
 * that do not close, and with each backslash before punctuation escaped,
 * which would escape it, as one in a path of Windows' can be.
 */
function linkDestination(target: string): string {
  const escaped = target.replace(/\\(?=[!-/:-@[-`{-~]|$)/g, '\\\\').replace(/\n/g, '%0A')
  if (target !== '' && !/[\s<>]/.test(target) && hasBalancedParentheses(target)) return escaped
  return `<${escaped.replace(/[<>]/g, '\\$&')}>`
}

/**
 * The picture or the video at `file`, a path or a reference, as a
 * description shows it on a line of its own: `![alt](…)` for a picture,
 * with `alt` as Markdown, and `<video src="…" controls></video>` for a video.
 */
export function issueMediaMarkdown(file: string, alt = ''): string {
  return issueMediaType(file).startsWith('video/')
    ? `<video src="${escapeAttribute(file)}" controls></video>`
    : `![${alt}](${linkDestination(file)})`
}

/** `markdown` with `blocks`, pictures and videos (see `issueMediaMarkdown`), at its end, each on a line of its own. */
export function withMediaAtEnd(markdown: string, blocks: readonly string[]): string {
  if (blocks.length === 0) return markdown
  return [markdown.trimEnd(), ...blocks].filter((part) => part !== '').join('\n\n')
}

/** A backslash in a bare destination: one that escapes punctuation, or one as it is, as before a space. */
const BACKSLASH = String.raw`\\[!-/:-@[-\`{-~]|\\(?![!-/:-@[-\`{-~])`

/**
 * A Markdown picture: its text, its destination, bare or in angle brackets,
 * and its title, with the space before it.
 */
const MARKDOWN_PICTURE = new RegExp(
  String.raw`!\[((?:\\.|[^\\\]])*)\]\(\s*` +
    String.raw`(<(?:\\.|[^\\<>\n])*>|(?:${BACKSLASH}|[^\\\s()<]|\((?:${BACKSLASH}|[^\\\s()])*\))+)` +
    String.raw`((?:\s+(?:"(?:\\.|[^\\"])*"|'(?:\\.|[^\\'])*'))?)\s*\)`,
  'g',
)

/** A picture as an `<img>` tag, as one of a size of its own is written, or a video, by the `src` in quotes. */
const HTML_MEDIA =
  /<img\b[^>]*?\ssrc=(?:"([^"]*)"|'([^']*)')[^>]*>|<video\b[^>]*?\ssrc=(?:"([^"]*)"|'([^']*)')[^>]*>\s*<\/video>/gi

/** The `src` of an `<img>` or a `<video>`, to put another in place of it. */
const SRC_ATTRIBUTE = /(\ssrc=)(?:"[^"]*"|'[^']*')/i

/** A picture or a video a description shows: where it is written, and what it shows. */
interface ShownMedia {
  start: number
  end: number
  /** All of it, as it is written. */
  written: string
  /** The path, reference or address of what it shows, as the editor reads it. */
  src: string
  /** It as it is written, showing `src` in place of its own. */
  showing(src: string): string
}

/** The value of an HTML attribute as it is read: with the characters it escapes as they are. */
function attributeValue(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;|&#x0*27;|&apos;/gi, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

/**
 * The pictures and videos a description shows, in the order they come: in
 * Markdown pictures and in `<img>` and `<video>` tags. Not those it only
 * refers to otherwise, as a link does.
 */
function shownMedia(markdown: string): ShownMedia[] {
  const found: ShownMedia[] = []
  for (const match of markdown.matchAll(MARKDOWN_PICTURE)) {
    const [written, alt, destination, title] = match as unknown as [string, string, string, string]
    const bare = destination.startsWith('<') ? destination.slice(1, -1) : destination
    found.push({
      start: match.index,
      end: match.index + written.length,
      written,
      src: bare.replace(/\\([!-/:-@[-`{-~])/g, '$1'),
      showing: (src) => `![${alt}](${linkDestination(src)}${title})`,
    })
  }
  for (const match of markdown.matchAll(HTML_MEDIA)) {
    const [written, ...values] = match
    found.push({
      start: match.index,
      end: match.index + written.length,
      written,
      src: attributeValue(values.find((value) => value !== undefined) ?? ''),
      showing: (src) => written.replace(SRC_ATTRIBUTE, `$1"${escapeAttribute(src)}"`),
    })
  }
  found.sort((one, other) => one.start - other.start)
  // A picture written inside another's tag, which no editor writes, is part of that one.
  return found.filter((shown, index) => index === 0 || shown.start >= found[index - 1]!.end)
}

/** Whether a description shows `src` from Hoot: a file kept, or a file on the computer of the issue. */
const isIssueMedia = (src: string): boolean =>
  issueMediaNameOf(src) !== null || issueMediaPathType(src) !== null

/**
 * `after`, a description written again from `before`, with the pictures and
 * videos of Hoot's `before` showed and `after` left out put back at its end,
 * as `before` showed them: so that what an issue shows stays whatever
 * rewrites its text. One `after` still refers to otherwise, as a link does,
 * is not put back.
 */
export function withMediaKept(before: string, after: string): string {
  const kept = new Set(shownMedia(after).map((shown) => shown.src))
  const lost = new Map<string, string>()
  for (const { src, written } of shownMedia(before)) {
    if (!isIssueMedia(src) || kept.has(src) || after.includes(src) || lost.has(src)) continue
    lost.set(src, written)
  }
  return withMediaAtEnd(after, [...lost.values()])
}

/**
 * A description with each picture and video it shows from Hoot shown from
 * what `replace` gives for what it shows now (see `isIssueMedia`), written
 * as it was otherwise; one `replace` gives `null` for stays as it is.
 */
export function withMediaReplaced(
  markdown: string,
  replace: (src: string) => string | null,
): string {
  let replaced = ''
  let last = 0
  for (const shown of shownMedia(markdown)) {
    const src = isIssueMedia(shown.src) ? replace(shown.src) : null
    if (src === null) continue
    replaced += markdown.slice(last, shown.start) + shown.showing(src)
    last = shown.end
  }
  return replaced + markdown.slice(last)
}

/** The files on the computer of the issue a description shows pictures and videos from, by their paths, each once. */
export function issueMediaPaths(markdown: string): string[] {
  return [
    ...new Set(
      shownMedia(markdown)
        .map((shown) => shown.src)
        .filter((src) => issueMediaPathType(src) !== null),
    ),
  ]
}

/** Escapes a value for a quoted HTML attribute, in either quotes. */
function escapeAttribute(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
    .replaceAll('<', '&lt;')
}

/**
 * The folders the files kept are in where an agent is given their paths
 * (see `withMediaPaths`), on any system: the folder Hoot keeps them in, in
 * its user data directory, and `.hoot/tmp/media` of an agent's folder,
 * which it was given copies in before, and still is those of another
 * computer's issues.
 */
const GIVEN = String.raw`(?:data[\\/]issue-media|\.hoot[\\/]tmp[\\/]media)[\\/]`

/**
 * The path of a file kept as an agent is given it: in angle brackets or in
 * quotes, whole; or bare, where a path can start (after a space, a bracket
 * or a backtick, from a drive, `/`, `\\`, `~` or `.`), up to the first space.
 * A bare path with spaces is not taken, rather than a part of it.
 */
const GIVEN_PATH = new RegExp(
  String.raw`<(?:[^<>\n]*[\\/])?${GIVEN}(${NAME})>` +
    String.raw`|(["'])(?:[^"'\n]*[\\/])?${GIVEN}(${NAME})\2` +
    String.raw`|(?<![^\s(\[\x60])(?:(?:[A-Za-z]:|\\\\|[/~.])[^\s<>"'()]*[\\/])?${GIVEN}(${NAME})${NAME_END}`,
  'g',
)

/** The names of the files kept whose paths, as agents are given them, a description has (see `withMediaReferences`), each once. */
export function givenMediaNames(markdown: string): string[] {
  return [
    ...new Set(
      Array.from(markdown.matchAll(GIVEN_PATH), (match) => (match[1] ?? match[3] ?? match[4])!),
    ),
  ]
}

/**
 * A description an agent wrote with the paths of files kept it was given
 * (see `withMediaPaths`) in it, with the reference to each file `isKept`
 * says Hoot keeps in place of the path: so that a description an agent
 * writes from the one it was given shows its pictures and videos as that
 * one does, and the files it shows stay kept.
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
