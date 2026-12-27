/**
 * The script that translates what the user selects, which every page has while the extension is
 * on: a button shows beside it, and a press on that puts its translation there. It hears no
 * messages, as those to a page are for the script that translates all of it (see `pageState`).
 */
import { isForeign, languageOf } from './languages'
import {
  isExtensionOn,
  SELECTION,
  type PageSettings,
  type SelectionAnswer,
  type SelectionQuestion,
  type WorkerRequest,
} from './messages'
import { TRANSLATION } from './paragraphs'
import type { Point } from './place'
import { SelectionCard } from './selection-card'

/** The longest text that is translated by itself, in characters: for more there is the page's own translation. */
const MAX_LENGTH = 5_000

/** The length up to which a text says too little by itself, and how much is read on either side of it then. */
const SHORT_LENGTH = 200
const REACH = 300

/** The most texts of a page that are looked at for that, many of which may be hidden. */
const MAX_TEXTS = 200

/** What is selected in the page, and where. */
interface Selected {
  text: string
  range: Range
}

/** Whether a node is part of a translation that the page has already, as when all of it is translated. */
const isTranslation = (node: Node): boolean => node.parentElement?.closest(TRANSLATION) != null

/** What is selected, also in those of `roots`; `null` for nothing, and in a field, which the user writes in. */
function selectedIn(roots: ShadowRoot[]): Selected | null {
  const selection = getSelection()
  const [found] = selection?.getComposedRanges({ shadowRoots: roots }) ?? []
  if (selection === null || found === undefined) return null
  const { startContainer, startOffset, endContainer, endOffset } = found
  // The page has of what is selected in a field only which one it is in.
  const field = startContainer.childNodes[startOffset]
  if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) return null
  const range = document.createRange()
  range.setStart(startContainer, startOffset)
  range.setEnd(endContainer, endOffset)
  return { text: selection.toString().trim(), range }
}

/** What the page says on one side of a place in it, as far as `REACH`. */
function textBeside(node: Node, offset: number, step: 'previousNode' | 'nextNode'): string {
  const isBefore = step === 'previousNode'
  const own = node instanceof Text ? node.data : ''
  const said = [isBefore ? own.slice(0, offset) : own.slice(offset)]
  let length = said[0]!.length
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  walker.currentNode = node
  for (let looked = 0; length < REACH && looked < MAX_TEXTS; looked += 1) {
    const next = walker[step]() as Text | null
    if (next === null) break
    if (next.data.trim() === '' || isTranslation(next)) continue
    if (!next.parentElement?.checkVisibility()) continue
    said[isBefore ? 'unshift' : 'push'](next.data)
    length += next.data.length
  }
  const text = said.join(' ')
  return isBefore ? text.slice(-REACH) : text.slice(0, REACH)
}

/** A selected text with what stands around it in the page, which tells what so few words mean there. */
function around({ text, range }: Selected): string {
  const before = textBeside(range.startContainer, range.startOffset, 'previousNode')
  const after = textBeside(range.endContainer, range.endOffset, 'nextNode')
  return (before + text + after).replace(/\s+/g, ' ').trim()
}

/** What is translated with now; `null` once the extension is off, which leaves its scripts in the pages. */
async function settingsNow(): Promise<PageSettings | null> {
  try {
    return await chrome.runtime.sendMessage<WorkerRequest, PageSettings>({ kind: 'settings' })
  } catch {
    return null
  }
}

/** The translations the page has had, by what was asked. */
const known = new Map<string, string>()
let card: SelectionCard | null = null
/** What the button is shown for. */
let offered = ''
let asking: chrome.runtime.Port | null = null
/** Which of the things that are shown, one after the other, is the last: what comes late for another is dropped. */
let last = 0

/** Nothing is waited for any more. */
function stopAsking(): void {
  asking?.disconnect()
  asking = null
}

function hide(): void {
  last += 1
  card?.hide()
  stopAsking()
}

/** Shows the button beside what is selected now, where the pointer left it at `end`, if it can be translated. */
async function offer(roots: ShadowRoot[], end: Point | null): Promise<void> {
  const selected = selectedIn(roots)
  if (selected === null || isTranslation(selected.range.startContainer)) return
  const { text } = selected
  if (text.length > MAX_LENGTH || !/\p{L}/u.test(text)) return
  last += 1
  const mine = last
  const settings = await settingsNow()
  if (settings?.selection !== true) return
  const { target, words } = settings
  const passage = text.length > SHORT_LENGTH ? text : around(selected)
  const { lang } = document.documentElement
  const told = [await languageOf(text), await languageOf(passage), lang]
  if (mine !== last || !isForeign(text, passage, told, target)) return
  card ??= new SelectionCard(hide)
  offered = text
  card.offer(selected.range, end, words.selection, () => {
    void translate(text, passage === text ? undefined : passage)
  })
}

/** Shows the translation of a selected text in place of its button. */
async function translate(text: string, passage: string | undefined): Promise<void> {
  const mine = last
  const shown = card!
  shown.open()
  const settings = await settingsNow()
  if (mine !== last) return
  if (settings === null) {
    hide()
    return
  }
  const { target, agentId, words } = settings
  const question = { text, around: passage, target, agentId, title: document.title }
  const key = JSON.stringify(question)
  const translation = known.get(key)
  if (translation !== undefined) {
    shown.show(translation, target, true, words)
    return
  }
  asking = chrome.runtime.connect({ name: SELECTION })
  const fail = (reason: string) => shown.fail(reason, words, () => void translate(text, passage))
  asking.onMessage.addListener((answer: SelectionAnswer) => {
    if ('failed' in answer) {
      stopAsking()
      fail(answer.failed)
      return
    }
    shown.show(answer.translation, target, answer.done, words)
    if (!answer.done) return
    stopAsking()
    known.set(key, answer.translation)
  })
  // The service worker is gone.
  asking.onDisconnect.addListener(() => {
    asking = null
    fail('')
  })
  asking.postMessage(question satisfies SelectionQuestion)
}

/** Whether an event is on what is shown here, rather than on the page. */
const isOwn = ({ target }: Event): boolean => card !== null && target === card.host

/** Whether anything was selected since the user last pressed the pointer or Shift: what was before stays so after a click on a button of the page. */
let isNew = false

function watch(): void {
  addEventListener(
    'pointerdown',
    (event) => {
      if (isOwn(event)) return
      isNew = false
      hide()
    },
    true,
  )
  addEventListener(
    'pointerup',
    (event) => {
      if (event.button !== 0 || isOwn(event)) return
      const roots = event.composedPath().filter((one) => one instanceof ShadowRoot)
      const end = { x: event.clientX, y: event.clientY }
      // A click on what is selected takes that back only once this is over.
      setTimeout(() => {
        if (isNew) void offer(roots, end)
      })
    },
    true,
  )
  // Selected with the arrow keys.
  addEventListener(
    'keyup',
    ({ key }) => {
      if (key === 'Shift' && isNew && !card?.isShown) void offer([], null)
    },
    true,
  )
  addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Shift' && !event.repeat) isNew = false
      if (event.key !== 'Escape' || !card?.isShown) return
      // The page closes nothing of its own for it.
      if (card.isOpen) {
        event.preventDefault()
        event.stopImmediatePropagation()
      }
      hide()
    },
    true,
  )
  document.addEventListener('selectionchange', () => {
    isNew = true
    // The page or a key selected something else. A translation stays, as it can be selected too.
    if (card?.isShown && !card.isOpen && getSelection()?.toString().trim() !== offered) hide()
  })
  chrome.storage.local.onChanged.addListener(({ selection }) => {
    if (selection?.newValue === false) hide()
  })
}

/** Where the script says that it is at work: the worker puts it into pages that may have it (see `reachOpenPages`). */
const world = globalThis as typeof globalThis & { isSelectionWatched?: () => boolean }
// A picture opened by itself has no body, and no place for the button.
if (document.body !== null && !world.isSelectionWatched?.()) {
  world.isSelectionWatched = isExtensionOn
  watch()
}
