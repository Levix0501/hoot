import type { PageNote } from './browser-page'
import { isLoopbackHost } from './remote'
import { sessionShortcut, type SessionShortcut } from './session-shortcuts'
import { hasPrimaryModifier, type PrimaryModifier } from './shortcuts'

/**
 * The session the pages of Hoot's browser tabs run in: kept on disk, so that
 * what a site remembers, such as a login, lasts from one run of Hoot to the
 * next, and apart from Hoot's own.
 */
export const BROWSER_PARTITION = 'persist:hoot-browser'

/** Whether a browser tab may show `url`: an http or https address. */
export function isBrowserAddress(url: string): boolean {
  try {
    const { protocol } = new URL(url)
    return protocol === 'http:' || protocol === 'https:'
  } catch {
    return false
  }
}

/** An address as Hoot shows it: without its scheme and the slash it ends with. */
export function shownAddress(url: string): string {
  return url.replace(/^https?:\/\//, '').replace(/\/$/, '')
}

/**
 * Whether a link leads to this computer, as one a program prints for a
 * server it started does: an http or https address of a loopback host (see
 * `isLoopbackHost`).
 */
export function isLoopbackLink(link: string): boolean {
  return isBrowserAddress(link) && isLoopbackHost(new URL(link).hostname)
}

/** A page a server serves now, and the command that started the server, where it is known. */
export interface RunningPage {
  url: string
  /** `pnpm dev`; `null` where the system does not tell. */
  command: string | null
}

/** A host as it is typed: a name or an IPv4 address, with or without a port. */
const TYPED_HOST = /^(\[[0-9a-f:.]+\]|[^\s/:?#[\]@]+)(:\d{1,5})?$/i

/**
 * The name of a site as it is typed: words of letters, digits, `-` and `_`
 * with a dot between each and the next, the last no number, unlike `.env`,
 * `"a.ts"` or `1.2.3`.
 */
const SITE_NAME = /^(?:[\p{L}\p{M}\p{N}_-]+\.)+(?!\d+\.?$)[\p{L}\p{M}\p{N}_-]+\.?$/u

/**
 * The address a browser tab goes to for what was typed in its address bar:
 * an http or https address as it is; a host, with or without a port and a
 * path, by http for this computer's own addresses (`localhost:5173`,
 * `127.0.0.1:8080/admin`) and by https for another (`example.com`). `null`
 * for anything else, such as words with spaces or another kind of address.
 */
export function typedAddress(typed: string): string | null {
  const text = typed.trim()
  if (/^https?:\/\//i.test(text)) return isBrowserAddress(text) ? new URL(text).href : null
  if (text === '' || /\s/.test(text)) return null
  const end = text.search(/[/?#]/)
  const host = TYPED_HOST.exec(end === -1 ? text : text.slice(0, end))
  if (host === null) return null
  const name = host[1]!.toLowerCase()
  const scheme =
    isLoopbackHost(name) || /^\d{1,3}(\.\d{1,3}){3}$/.test(name)
      ? 'http'
      : SITE_NAME.test(name)
        ? 'https'
        : null
  if (scheme === null) return null
  const url = `${scheme}://${text}`
  return isBrowserAddress(url) ? new URL(url).href : null
}

/**
 * Text from a page made safe to paste into a terminal: an escape character
 * shows as ␛ and cannot end the paste or start a command, other control
 * characters but line breaks and tabs go, and every line break is `\n`.
 */
export function pasteSafe(text: string): string {
  return (
    text
      .replace(/\r\n?/g, '\n')
      .replaceAll('\u001b', '\u241b')
      // oxlint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '')
  )
}

/**
 * A piece of what an agent is sent for notes (see `notesParts`): text, or the
 * path of a picture, which is pasted on its own, as agents take a picture
 * only from a paste that is a path and nothing else.
 */
export type NotesPart = { kind: 'text'; text: string } | { kind: 'picture'; path: string }

/**
 * What an agent is sent for notes on the page at `url`, as the pieces pasted
 * one after the other: the address, on a line of its own, then for each note
 * a block of its element's label and text, the picture of it given
 * (`pictures`, by note; `null` for none), where it is in the page and its
 * size, its styles, and what the user wrote.
 *
 * The address is a piece of its own after a line break, which keeps the
 * notes apart from what the user left typed in the agent's input: some
 * agents drop the line break that a long paste starts with, and some ignore
 * a paste of nothing but a line break. A space comes before a picture and a
 * line break after it, so that an agent that keeps its path as text keeps it
 * apart from the text around it.
 *
 *     http://localhost:5173/settings
 *
 *     1. button.save “Save changes” [picture]
 *        main.settings > div.actions > button.save · 123×36
 *        color #ffffff · background #1447e6 · 14px/20px Inter 500
 *        Make it a secondary button
 *
 * With `hint`, for an agent that Hoot could not tell of hoot's browser
 * commands as its session started, they end with `BROWSER_COMMANDS_HINT`.
 */
export function notesParts(
  url: string,
  notes: readonly PageNote[],
  pictures: readonly (string | null)[] = [],
  hint = false,
): NotesPart[] {
  const parts: NotesPart[] = [{ kind: 'text', text: `\n${pasteSafe(url)}` }]
  let text = ''
  notes.forEach((note, index) => {
    const { element } = note
    const label = element.text === '' ? element.label : `${element.label} “${element.text}”`
    text += pasteSafe(`\n\n${index + 1}. ${label}`)
    const picture = pictures[index] ?? null
    if (picture !== null) {
      parts.push({ kind: 'text', text: `${text} ` }, { kind: 'picture', path: pasteSafe(picture) })
      text = ''
    }
    const lines = [
      `${element.selector} · ${element.size}`,
      ...(element.styles === '' ? [] : [element.styles]),
      ...note.text
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line !== ''),
    ]
    text += pasteSafe(lines.map((line) => `\n   ${line}`).join(''))
  })
  if (hint) text += BROWSER_COMMANDS_HINT
  if (text !== '') parts.push({ kind: 'text', text })
  return parts
}

/** The skill of Hoot's that tells agents of hoot's browser commands (see `agentSkillsFolder`). */
export const BROWSER_SKILL = 'hoot-browser'

/**
 * What notes sent to an agent end with when Hoot could not tell it of
 * hoot's browser commands as its session started, as it tells the others,
 * with a skill (`BROWSER_SKILL`): Codex's, which takes skills only from the
 * user's own folders.
 */
export const BROWSER_COMMANDS_HINT =
  '\n\nTo look at this page yourself, run `hoot browser screenshot` or `hoot browser console` ' +
  'in your shell; `hoot browser --help` tells more.'

/**
 * A key press in a browser tab's page that Hoot takes rather than the page:
 * one of the window's session shortcuts, which work wherever the keyboard
 * focus is (see `sessionShortcut`), or ⌘R (Ctrl+R on Windows), which loads
 * the page again, or ⌘L, which goes to the address bar, as in a browser.
 */
export type BrowserKey =
  | { kind: 'shortcut'; shortcut: SessionShortcut }
  | { kind: 'reload' }
  | { kind: 'address' }

/** A key press, as Electron tells it before the page has it. */
export interface BrowserKeyInput {
  key: string
  code: string
  meta: boolean
  control: boolean
  alt: boolean
  shift: boolean
}

/** What Hoot does for a key pressed in a browser tab's page; `null` for a key the page takes. */
export function browserKeyOf(input: BrowserKeyInput, modifier: PrimaryModifier): BrowserKey | null {
  const event = {
    key: input.key,
    code: input.code,
    metaKey: input.meta,
    ctrlKey: input.control,
    altKey: input.alt,
    shiftKey: input.shift,
    isComposing: false,
  }
  const shortcut = sessionShortcut(event)
  if (shortcut !== null) return { kind: 'shortcut', shortcut }
  if (!hasPrimaryModifier(event, modifier) || input.alt || input.shift) return null
  const key = input.key.toLowerCase()
  if (key === 'r') return { kind: 'reload' }
  if (key === 'l') return { kind: 'address' }
  return null
}
