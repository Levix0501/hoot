/**
 * The script that translates a page, put into it once the user asks for that:
 * each paragraph in sight gets its translation below it, and the page stays
 * as it is otherwise.
 */
import { batches } from './batches'
import { isIn } from './languages'
import {
  TRANSLATIONS,
  type PageAnswer,
  type PageQuestion,
  type PageRequest,
  type PageSettings,
} from './messages'
import { Notice } from './notice'
import { isBreak, Reader, TRANSLATION, translationNodes, type Paragraph } from './paragraphs'
import { partsFrom, withoutTags } from './tags'

/** How long reading the page may take before it goes on, in milliseconds. */
const SLICE_MS = 8

/** How long the page is not to change before what changed is read, and how long that is waited for at most. */
const SETTLE_MS = 400
const MAX_SETTLE_MS = 2_000

/** How long nothing may come into sight before what is there is asked for: the user scrolls past some. */
const GATHER_MS = 150

/** How far below what is in sight paragraphs are translated already. */
const AHEAD = '0px 0px 50% 0px'

/** How many questions of the page are answered at once. */
const MAX_QUESTIONS = 4

/** How often a text is asked for before the page goes without its translation. */
const MAX_TRIES = 2

/** How often the text of an element may become another, each soon after the last, before it is taken for a clock. */
const MAX_CHANGES = 3
const CLOCK_MS = 10_000

/** How often it is looked whether the extension was turned off, which a page is not told of. */
const ORPHAN_CHECK_MS = 1_000

/** How long the notice that there is nothing to translate is shown. */
const NOTHING_MS = 4_000

/** How much of the page its language is told by, in characters. */
const SAMPLE_LENGTH = 4_000

/** A paragraph of the page, with where its translation is. */
interface Entry {
  paragraph: Paragraph
  /** The element of its translation, once it needs one. */
  place: HTMLElement | null
  /** Whether it has its translation, or needs none. */
  done: boolean
}

async function languageOf(text: string): Promise<string | null> {
  const { isReliable, languages } = await chrome.i18n.detectLanguage(text)
  return isReliable ? (languages[0]?.language ?? null) : null
}

const same = (a: string, b: string): boolean => a.replace(/\s+/g, '') === b.replace(/\s+/g, '')

const isOwn = (node: Node): boolean => node.nodeName.toLowerCase() === TRANSLATION

/** The nearest element around a node in the page that is not shown within lines of text. */
function blockOf(node: Node): Element {
  let element = node instanceof Element ? node : node.parentElement!
  while (
    element !== document.body &&
    element.parentElement !== null &&
    /^(?:inline|contents)/.test(getComputedStyle(element).display)
  ) {
    element = element.parentElement
  }
  return element
}

const notice = new Notice()

/** The translation of a page, from when it is turned on until it is turned off. */
class Translation {
  /** The paragraphs there are, by the elements they are in. */
  private readonly entries = new Map<Element, Entry[]>()
  /** Those followed by their places, as others are in the same element. */
  private readonly places = new Map<Element, Entry>()
  /** What was not shown as it was read. */
  private readonly hidden = new Set<Element>()
  /** The paragraphs in sight whose translations are missing. */
  private readonly wanted = new Set<Entry>()
  /** The texts of the questions that are not answered yet, by their ids. */
  private readonly asked = new Map<number, readonly string[]>()
  private readonly tries = new Map<string, number>()
  /** How often the text of an element became another lately, and when it last did. */
  private readonly changes = new WeakMap<Element, { count: number; at: number }>()
  /** What the page cut off after some lines, and how. */
  private readonly unclamped = new Map<HTMLElement, string>()
  /** What is new in the page, or lost something, since that was read, and since when there is any. */
  private readonly changed = new Set<Node>()
  private changedAt = 0
  private readonly sight: IntersectionObserver
  private readonly mutations: MutationObserver
  private reading: Promise<void>
  private readingSoon = 0
  private askingSoon = 0
  private readonly orphanCheck: number
  private port: chrome.runtime.Port | null = null
  private lastId = 0
  private pageLanguage: string | null = null
  /** Whether it waits for the user, after it failed. */
  private paused = false
  private ended = false

  constructor(
    private readonly settings: PageSettings,
    /** The translations there are already, by what they are of. */
    private readonly known: Map<string, string>,
    private readonly onEnd: () => void,
  ) {
    // Those of a script that is gone, as the extension was turned off and on again.
    for (const place of document.querySelectorAll(TRANSLATION)) place.remove()
    const margins = { rootMargin: AHEAD, scrollMargin: AHEAD }
    this.sight = new IntersectionObserver((seen) => this.see(seen), margins)
    this.mutations = new MutationObserver((records) => this.follow(records))
    this.mutations.observe(document.body, { childList: true, characterData: true, subtree: true })
    this.orphanCheck = setInterval(() => this.isOrphan(), ORPHAN_CHECK_MS)
    this.reading = this.read([document.body]).then(() => {
      if (this.ended || this.entries.size > 0) return
      const { nothing, close } = settings.words
      this.end()
      notice.show({ text: nothing, close, lastsMs: NOTHING_MS })
    })
  }

  /** Puts the page back as it was. */
  end(): void {
    if (this.ended) return
    this.ended = true
    clearTimeout(this.readingSoon)
    clearTimeout(this.askingSoon)
    clearInterval(this.orphanCheck)
    this.sight.disconnect()
    this.mutations.disconnect()
    this.port?.disconnect()
    notice.hide()
    for (const { place } of [...this.entries.values()].flat()) place?.remove()
    for (const [element, clamp] of this.unclamped) element.style.webkitLineClamp = clamp
    this.onEnd()
  }

  /** Reads the paragraphs in `roots`, and follows those that are to be translated. */
  private async read(roots: readonly Element[]): Promise<void> {
    const found: Paragraph[] = []
    const reader = new Reader((element) => {
      this.hidden.add(element)
      this.sight.observe(element)
    })
    let until = performance.now() + SLICE_MS
    for (const root of roots) {
      for (const paragraph of reader.paragraphs(root)) {
        if (paragraph !== null) found.push(paragraph)
        if (performance.now() < until) continue
        await scheduler.yield()
        if (this.ended) return
        until = performance.now() + SLICE_MS
      }
    }
    const { target } = this.settings
    const sample = found.map(({ words }) => words).join('\n')
    this.pageLanguage ??= await languageOf(sample.slice(0, SAMPLE_LENGTH))
    const pageLanguage = this.pageLanguage ?? document.documentElement.lang
    const foreign = await Promise.all(
      found.map(
        async ({ words }) => !isIn(words, (await languageOf(words)) ?? pageLanguage, target),
      ),
    )
    if (this.ended) return
    this.update(
      roots,
      found.filter((_, index) => foreign[index]),
    )
  }

  /** Follows the paragraphs found in `roots` from now on, in place of those that were there. */
  private update(roots: readonly Element[], found: readonly Paragraph[]): void {
    const now = Map.groupBy(found, ({ parent }) => parent)
    for (const [parent, entries] of this.entries) {
      if (parent.isConnected && !roots.some((root) => root.contains(parent))) continue
      const there = now.get(parent) ?? []
      for (const entry of entries) {
        const again = there.findIndex(({ text }) => text === entry.paragraph.text)
        if (again === -1) {
          this.forget(entry)
          this.countChange(parent)
          continue
        }
        entry.paragraph = there[again]!
        there.splice(again, 1)
        // The page took it away with what was around it.
        if (entry.place !== null) this.placeOf(entry)
      }
    }
    for (const paragraph of [...now.values()].flat()) {
      if (paragraph.parent.isConnected) this.add(paragraph)
    }
    for (const element of this.hidden) if (!element.isConnected) this.hidden.delete(element)
  }

  private countChange(parent: Element): void {
    const { count, at } = this.changes.get(parent) ?? { count: 0, at: 0 }
    const now = Date.now()
    this.changes.set(parent, { count: now - at < CLOCK_MS ? count + 1 : 1, at: now })
  }

  private add(paragraph: Paragraph): void {
    const { parent } = paragraph
    if ((this.changes.get(parent)?.count ?? 0) >= MAX_CHANGES) return
    const entry: Entry = { paragraph, place: null, done: false }
    const beside = this.entries.get(parent)
    if (beside === undefined) {
      this.entries.set(parent, [entry])
      // One without a box is never in sight.
      if (getComputedStyle(parent).display === 'contents') this.followPlace(entry)
      else this.sight.observe(parent)
      return
    }
    for (const other of beside) if (!other.done) this.followPlace(other)
    beside.push(entry)
    this.followPlace(entry)
  }

  /** Follows a paragraph by where its translation goes, which is at its end. */
  private followPlace(entry: Entry): void {
    const place = this.placeOf(entry)
    if (this.places.has(place)) return
    this.sight.unobserve(entry.paragraph.parent)
    this.places.set(place, entry)
    this.sight.observe(place)
  }

  private placeOf(entry: Entry): HTMLElement {
    entry.place ??= document.createElement(TRANSLATION)
    if (!entry.place.isConnected) entry.paragraph.last.after(entry.place)
    return entry.place
  }

  private forget(entry: Entry): void {
    const { parent } = entry.paragraph
    const left = (this.entries.get(parent) ?? []).filter((other) => other !== entry)
    if (left.length > 0) this.entries.set(parent, left)
    else {
      this.entries.delete(parent)
      this.sight.unobserve(parent)
    }
    this.wanted.delete(entry)
    if (entry.place === null) return
    this.places.delete(entry.place)
    this.sight.unobserve(entry.place)
    entry.place.remove()
  }

  /** The page changed: what is new in it is read once it settles. */
  private follow(records: readonly MutationRecord[]): void {
    const changed: Node[] = []
    for (const { target, addedNodes, removedNodes } of records) {
      const element = target instanceof Element ? target : target.parentElement
      if (element === null || element.closest(TRANSLATION) !== null) continue
      // Of what is taken away here, the page is as it was.
      const lost = [...removedNodes].some((node) => !isOwn(node) || this.hasPlace(node))
      if (element !== target || lost) changed.push(target)
      changed.push(...[...addedNodes].filter((node) => !isOwn(node)))
    }
    if (changed.length > 0) this.readSoon(changed)
  }

  private hasPlace(node: Node): boolean {
    return [...this.entries.values()].flat().some(({ place }) => place === node)
  }

  private readSoon(changed: readonly Node[]): void {
    const now = performance.now()
    if (this.changed.size === 0) this.changedAt = now
    for (const node of changed) this.changed.add(node)
    clearTimeout(this.readingSoon)
    const wait = Math.min(SETTLE_MS, this.changedAt + MAX_SETTLE_MS - now)
    this.readingSoon = setTimeout(() => {
      const blocks = new Set([...this.changed].filter((node) => node.isConnected).map(blockOf))
      this.changed.clear()
      const roots = [...blocks].filter(
        (root) => ![...blocks].some((other) => other !== root && other.contains(root)),
      )
      this.reading = this.reading.then(() => (this.ended ? undefined : this.read(roots)))
    }, wait)
  }

  private see(seen: readonly IntersectionObserverEntry[]): void {
    for (const { target, isIntersecting } of seen) {
      if (this.hidden.has(target)) {
        if (!isIntersecting) continue
        this.hidden.delete(target)
        this.sight.unobserve(target)
        this.readSoon([target])
        continue
      }
      const entry = this.places.get(target) ?? this.entries.get(target)?.[0]
      if (entry === undefined || entry.done) continue
      if (isIntersecting) this.want(entry)
      else if (!this.isAsked(entry.paragraph.text)) this.unwant(entry)
    }
    this.askSoon()
  }

  private askSoon(): void {
    clearTimeout(this.askingSoon)
    this.askingSoon = setTimeout(() => this.ask(), GATHER_MS)
  }

  private want(entry: Entry): void {
    const { text } = entry.paragraph
    const translation = this.known.get(text)
    if (translation !== undefined) this.show(entry, translation)
    else if ((this.tries.get(text) ?? 0) < MAX_TRIES) {
      this.wanted.add(entry)
      if (!this.paused) this.placeOf(entry).dataset.state = 'waiting'
    }
  }

  private unwant(entry: Entry): void {
    this.wanted.delete(entry)
    if (entry.place !== null) delete entry.place.dataset.state
  }

  private show(entry: Entry, translation: string): void {
    const { paragraph } = entry
    const { parent, text } = paragraph
    this.unwant(entry)
    entry.done = true
    this.sight.unobserve(this.places.has(entry.place!) ? entry.place! : parent)
    // It is in the language already, or a name.
    if (same(withoutTags(translation), withoutTags(text))) return
    const clean = text.includes('\n') ? translation : translation.replace(/\s+/g, ' ')
    const place = this.placeOf(entry)
    place.dataset.state = 'shown'
    place.lang = this.settings.target
    place.dir = 'auto'
    place.replaceChildren(...translationNodes(partsFrom(clean, paragraph.kept.length), paragraph))
    // It ends its line itself: a break after it would make one more.
    const next = place.nextSibling
    if (isBreak(next)) next!.after(place)
    this.unclamp(parent)
  }

  /** Shows all of what a translation was added to, where the page cuts it off after some lines. */
  private unclamp(element: Element): void {
    for (let around: Element | null = element, up = 0; around !== null && up < 4; up += 1) {
      if (around instanceof HTMLElement && getComputedStyle(around).webkitLineClamp !== 'none') {
        this.unclamped.set(around, around.style.webkitLineClamp)
        around.style.webkitLineClamp = 'none'
      }
      around = around.parentElement
    }
  }

  private isAsked(text: string): boolean {
    return [...this.asked.values()].some((texts) => texts.includes(text))
  }

  /** Asks for the paragraphs in sight, those at the top first, as far as there are not too many questions yet. */
  private ask(): void {
    const questions = MAX_QUESTIONS - this.asked.size
    if (this.ended || this.paused || this.isOrphan() || questions < 1) return
    const asked = new Set([...this.asked.values()].flat())
    const texts = [...this.wanted]
      .map(({ paragraph }) => paragraph)
      .filter(({ text, parent }) => parent.isConnected && !asked.has(text))
      .toSorted((a, b) =>
        a.last.compareDocumentPosition(b.last) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
      )
      .map(({ text }) => text)
    for (const batch of batches([...new Set(texts)], questions)) {
      this.lastId += 1
      this.asked.set(this.lastId, batch)
      const { target, agentId } = this.settings
      this.connection().postMessage({
        id: this.lastId,
        agentId,
        target,
        title: document.title,
        texts: batch,
      } satisfies PageQuestion)
    }
  }

  private connection(): chrome.runtime.Port {
    if (this.port !== null) return this.port
    const port = chrome.runtime.connect({ name: TRANSLATIONS })
    port.onMessage.addListener((answer: PageAnswer) => this.hear(answer))
    // The service worker stopped, as it does while it is asked nothing, or the extension
    // was turned off, which shows only a moment later.
    port.onDisconnect.addListener(() => {
      this.port = null
      for (const id of this.asked.keys()) this.finish(id)
      this.askSoon()
    })
    this.port = port
    return port
  }

  private hear(answer: PageAnswer): void {
    const texts = this.asked.get(answer.id)
    if (texts === undefined) return
    if ('failed' in answer) {
      this.asked.delete(answer.id)
      this.fail(answer.failed)
      return
    }
    for (const [at, translation] of answer.translations) this.known.set(texts[at]!, translation)
    for (const entry of this.wanted) {
      const translation = this.known.get(entry.paragraph.text)
      if (translation !== undefined) this.show(entry, translation)
    }
    if (!answer.done) return
    this.finish(answer.id)
    this.ask()
  }

  /** A question is over: what it left out is asked for again, but not forever. */
  private finish(id: number): void {
    for (const text of this.asked.get(id) ?? []) {
      if (!this.known.has(text)) this.tries.set(text, (this.tries.get(text) ?? 0) + 1)
    }
    this.asked.delete(id)
    for (const entry of this.wanted) {
      if ((this.tries.get(entry.paragraph.text) ?? 0) >= MAX_TRIES) this.unwant(entry)
    }
  }

  /** Asks for nothing more until the user wants it to. */
  private fail(reason: string): void {
    this.paused = true
    for (const { place } of this.wanted) if (place !== null) delete place.dataset.state
    // The others that are answered at the same time fail the same way.
    if (notice.isShown) return
    const { failed, tryAgain, close } = this.settings.words
    notice.show({
      text: failed,
      reason,
      action: {
        label: tryAgain,
        run: () => {
          this.paused = false
          for (const entry of this.wanted) this.want(entry)
          this.ask()
        },
      },
      close,
      onClose: () => {
        const isAnyShown = [...this.entries.values()].flat().some(({ done }) => done)
        if (!isAnyShown) this.end()
      },
    })
  }

  /** Ends it once the extension was turned off, which leaves its scripts in the pages. */
  private isOrphan(): boolean {
    if (chrome.runtime?.id !== undefined) return false
    this.end()
    return true
  }
}

/** The translations the page has had, by the language and the agent, and what they are of. */
const known = new Map<string, Map<string, string>>()
let translation: Translation | null = null

function translate(settings: PageSettings): void {
  translation?.end()
  const key = `${settings.target} ${settings.agentId ?? ''}`
  const translations = known.get(key) ?? new Map<string, string>()
  known.set(key, translations)
  const begun = new Translation(settings, translations, () => {
    if (translation === begun) translation = null
  })
  translation = begun
}

chrome.runtime.onMessage.addListener((request: PageRequest, _sender, answer) => {
  if (request.kind === 'translate') translate(request.settings)
  if (request.kind === 'restore') translation?.end()
  answer(translation !== null)
})
