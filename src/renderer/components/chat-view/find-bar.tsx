import {
  ArrowDown01Icon,
  ArrowUp01Icon,
  Cancel01Icon,
  Search01Icon,
} from '@hugeicons/core-free-icons'
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
} from 'react'
import { hasPrimaryModifier } from '../../../shared/shortcuts'
import {
  MAX_MATCHES,
  REVEAL_SETTLE_MS,
  TOP_CLEARANCE,
  findQuery,
  findSameMatch,
  findStepElement,
  keepActiveIndex,
  revealMounted,
  revealRange,
  scanChatFind,
  stepIndex,
  type FindMatch,
  type FindReveal,
  type FindScan,
  type FoldedFindMatch,
  type FoldedContext,
} from '../../lib/chat-find'
import { clearChatFindHighlights, setChatFindHighlights } from '../../lib/chat-find-highlights'
import { useMessages } from '../../lib/messages'
import type { ShownItem } from '../../lib/steps'
import { api } from '../../lib/api'
import { formatModShortcut } from '../../lib/shortcuts'
import { TEXT_COLORS } from '../../lib/text-colors'
import { toast } from '../../lib/toast'
import { cn } from '../../lib/utils'
import { chatField, hasEarlier as viewHasEarlier, useChatViews } from '../../store/chat-view-store'
import { reducedMotion } from '../tasks/fly'
import { Icon } from '../icon'
import { Button } from '../ui/button'
import { Spinner } from '../ui/spinner'
import { CardButton } from './card'
import { composes } from './composer'
import type { EndKeeper } from './end-keeper'

/** How long the bar waits after the conversation changes before it indexes it again, in milliseconds. */
const REINDEX_MS = 150

/** How long loading earlier rows may take before find says it failed, in milliseconds. */
const EARLIER_MS = 2_000

/** How long find waits for a collapsed item to open and mount its content, in milliseconds. */
const REVEAL_MS = 1_000

/** What a session's find bar remembers between visits, while Hoot runs. */
export interface ChatFindState {
  open: boolean
  query: string
}

const remembered = new Map<string, ChatFindState>()

function rememberedOf(sessionId: string): ChatFindState {
  return remembered.get(sessionId) ?? { open: false, query: '' }
}

function remember(sessionId: string, state: ChatFindState): void {
  remembered.set(sessionId, state)
}

/** What a chat hands its find bar and keys. */
export interface ChatFindHandle {
  /** Handles a key press in this chat; `true` when find took it. */
  handleKey(event: KeyboardEvent): boolean
}

/** Everything `FindBar` shows and does, and what `Conversation` passes on to its items. */
export interface ChatFindController extends ChatFindHandle {
  /** A match in folded text that its item is to open to show. */
  findReveal: FindReveal | null
  open: boolean
  query: string
  matchCount: number
  activeIndex: number
  capped: boolean
  loadingEarlier: boolean
  inputRef: RefObject<HTMLInputElement | null>
  changeQuery(query: string): void
  step(delta: number): void
  close(): void
  loadEarlier(): void
  onInputKeyDown(event: KeyboardEvent): void
  onBarMouseDown(event: MouseEvent): void
}

export interface ChatFindOptions {
  sessionId: string
  scroller: RefObject<HTMLDivElement | null>
  end: RefObject<EndKeeper | null>
  /** Whether this chat's pane is the focused one. */
  focused: boolean
  /** Whether a viewer is open over the chat, which takes the keys. */
  overlayOpen: boolean
  /** Conversation items by id, for what folds away. */
  models: ReadonlyMap<string, ShownItem>
  folder: string
  /** What changes as the conversation does. */
  revision: unknown
  /** Loads earlier rows, as the button at the top of the conversation does. */
  loadEarlier: () => void
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()))
}

/** Whether a selection in `scroller` is short and on one line, as the text to fill the find bar with. */
function selectionPrefill(scroller: HTMLElement): string | null {
  const selection = window.getSelection()
  if (selection === null || selection.isCollapsed || selection.rangeCount === 0) return null
  const range = selection.getRangeAt(0)
  if (!scroller.contains(range.startContainer) || !scroller.contains(range.endContainer)) {
    return null
  }
  const text = selection.toString()
  if (text.includes('\n') || text.includes('\r')) return null
  const trimmed = text.trim()
  return trimmed.length >= 1 && trimmed.length <= 100 ? trimmed : null
}

/** Whether the focus is in a modal dialog, which takes its own keys. */
function inDialog(target: EventTarget | null): boolean {
  const element = target instanceof Element ? target : document.activeElement
  return (
    element instanceof Element && element.closest('[role="dialog"], [role="alertdialog"]') !== null
  )
}

/** Waits until `check` is true, watching `observe` and any diff shadow roots inside it, or until `timeoutMs` passes. */
function waitFor(check: () => boolean, timeoutMs: number, observe?: Element): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false
    let frame = 0
    let timer = 0
    const observed = new WeakSet<Node>()
    const observer = observe === undefined ? null : new MutationObserver(() => settle())
    const watch = () => {
      if (observer === null || observe === undefined) return
      observer.observe(observe, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['data-open'],
      })
      for (const host of observe.querySelectorAll('diffs-container')) {
        const shadow = host.shadowRoot
        if (shadow === null || observed.has(shadow)) continue
        observed.add(shadow)
        observer.observe(shadow, { childList: true, subtree: true, characterData: true })
      }
    }
    const finish = (ok: boolean) => {
      if (done) return
      done = true
      observer?.disconnect()
      cancelAnimationFrame(frame)
      window.clearTimeout(timer)
      resolve(ok)
    }
    const settle = () => {
      if (done) return
      if (check()) {
        finish(true)
        return
      }
      if (performance.now() >= deadline) finish(false)
    }
    const deadline = performance.now() + timeoutMs
    watch()
    if (check()) {
      finish(true)
      return
    }
    const tick = () => {
      if (done) return
      watch()
      settle()
      if (!done) frame = requestAnimationFrame(tick)
    }
    timer = window.setTimeout(() => finish(false), timeoutMs + 50)
    frame = requestAnimationFrame(tick)
  })
}

type FindKeyEvent = KeyboardEvent | globalThis.KeyboardEvent

function isComposing(event: FindKeyEvent): boolean {
  if ('nativeEvent' in event) return composes(event)
  return event.isComposing || event.keyCode === 229
}

function isIgnoredNode(node: Node | null, root: Element): boolean {
  let current: Element | null = node instanceof Element ? node : (node?.parentElement ?? null)
  while (current !== null && current !== root) {
    if (
      current.hasAttribute('data-find-ignore') ||
      current.getAttribute('aria-hidden') === 'true'
    ) {
      return true
    }
    current = current.parentElement
  }
  return false
}

/** Whether a DOM mutation inside the conversation can affect searchable text or collapsed state. */
function relevantMutation(record: MutationRecord, root: Element): boolean {
  if (typeof ShadowRoot !== 'undefined' && record.target.getRootNode() instanceof ShadowRoot) {
    return true
  }
  const target = record.target instanceof Element ? record.target : record.target.parentElement
  if (target === null) return false
  if (isIgnoredNode(target, root)) return false
  if (target.closest('[data-find-item]') !== null) return true
  if (record.type === 'childList') {
    for (const node of [...record.addedNodes, ...record.removedNodes]) {
      if (
        node instanceof Element &&
        (node.hasAttribute('data-find-item') || node.querySelector('[data-find-item]') !== null)
      ) {
        return true
      }
    }
  }
  return false
}

/** Waits until earlier rows of `sessionId` come, more than `rows`, or none are left, for as long as `EARLIER_MS`. */
function waitForMoreRows(sessionId: string, rows: number): Promise<boolean> {
  return new Promise((resolve) => {
    const view = useChatViews.getState().views[sessionId]
    if (view === undefined) {
      resolve(false)
      return
    }
    if ((view.content.rows?.length ?? 0) > rows) {
      resolve(true)
      return
    }
    if (!viewHasEarlier(view)) {
      resolve(false)
      return
    }
    const finish = (ok: boolean) => {
      stop()
      window.clearTimeout(timer)
      resolve(ok)
    }
    const stop = useChatViews.subscribe((state) => {
      const now = state.views[sessionId]
      if (now === undefined) {
        finish(false)
        return
      }
      if ((now.content.rows?.length ?? 0) > rows) {
        finish(true)
        return
      }
      if (!viewHasEarlier(now)) finish(false)
    })
    const timer = window.setTimeout(() => finish(false), EARLIER_MS)
  })
}

/** Runs find in a conversation: shortcuts, debounced indexing, highlights, reveal and scrolling. */
export function useChatFind({
  sessionId,
  scroller,
  end,
  focused,
  overlayOpen,
  models,
  folder,
  revision,
  loadEarlier,
}: ChatFindOptions): ChatFindController {
  const { chatView } = useMessages()
  const [state, setState] = useState<ChatFindState>(() => ({ ...rememberedOf(sessionId) }))
  const [counts, setCounts] = useState({ count: 0, activeIndex: -1, capped: false })
  const [findReveal, setFindReveal] = useState<FindReveal | null>(null)
  const [loadingEarlier, setLoadingEarlier] = useState(false)

  const stateRef = useRef(state)
  const matchesRef = useRef<FindMatch[]>([])
  const cappedRef = useRef(false)
  const activeRef = useRef(-1)
  const lastActiveRef = useRef<FindMatch | null>(null)
  const seqRef = useRef(0)
  const earlierSeqRef = useRef(0)
  const nonceRef = useRef(0)
  const mountedRef = useRef(true)
  const revealingRef = useRef(false)
  const modelsRef = useRef(models)
  const contextRef = useRef<FoldedContext>({ folder, words: chatView })
  const chatViewRef = useRef(chatView)
  const loadEarlierRef = useRef(loadEarlier)
  const inputRef = useRef<HTMLInputElement>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const pendingFocusRef = useRef(false)
  const loadingRef = useRef(false)
  const restoredRef = useRef(state.open && state.query.trim() !== '')
  const scheduleRef = useRef<(() => void) | null>(null)
  const latestRef = useRef<{
    scanWith(query: string): FindScan
    setMatches(scan: FindScan, active: number): void
    revealMatch(index: number, smooth: boolean, scroll: boolean): void
    backgroundReindex(): void
    pickInitial(matches: readonly FindMatch[]): number
    handleKey(event: FindKeyEvent): boolean
  } | null>(null)

  const scanWith = (query: string): FindScan => {
    const root = scroller.current
    if (root === null) return { matches: [], capped: false }
    return scanChatFind({
      root,
      models: modelsRef.current,
      query,
      context: contextRef.current,
    })
  }

  const applyHighlights = () => {
    if (!mountedRef.current) return
    const matches = matchesRef.current
    const active = activeRef.current
    const ranges: Range[] = []
    let current: Range | null = null
    for (let at = 0; at < matches.length; at += 1) {
      const match = matches[at]!
      if (match.kind !== 'dom') continue
      ranges.push(match.range)
      if (at === active) current = match.range
    }
    setChatFindHighlights(sessionId, ranges, current)
  }

  const setMatches = (scan: FindScan, active: number) => {
    if (!mountedRef.current) return
    matchesRef.current = scan.matches
    cappedRef.current = scan.capped
    activeRef.current = active
    lastActiveRef.current = active >= 0 ? (scan.matches[active] ?? null) : null
    setCounts({ count: scan.matches.length, activeIndex: active, capped: scan.capped })
    applyHighlights()
  }

  const pickInitial = (matches: readonly FindMatch[]): number => {
    const root = scroller.current
    if (root === null || matches.length === 0) return -1
    const threshold = root.getBoundingClientRect().top + TOP_CLEARANCE
    const items = new Map<string, HTMLElement>()
    for (const element of root.querySelectorAll<HTMLElement>('[data-find-item]')) {
      const id = element.getAttribute('data-find-item')
      if (id !== null && !items.has(id)) items.set(id, element)
    }
    const itemBottoms = new Map<string, number>()
    for (let at = 0; at < matches.length; at += 1) {
      const match = matches[at]!
      const item = items.get(match.itemId) ?? null
      if (item !== null) {
        let bottom = itemBottoms.get(match.itemId)
        if (bottom === undefined) {
          bottom = item.getBoundingClientRect().bottom
          itemBottoms.set(match.itemId, bottom)
        }
        // Skip every match in an item wholly above the safe top threshold.
        if (bottom < threshold) continue
      }
      let top: number
      if (match.kind === 'dom') {
        top = match.range.getBoundingClientRect().top
      } else if (item === null) {
        top = 0
      } else {
        const step =
          match.stepId === null
            ? null
            : item.getAttribute('data-find-step') === match.stepId
              ? item
              : findStepElement(item, match.stepId)
        top = (step ?? item).getBoundingClientRect().top
      }
      if (top >= threshold) return at
    }
    return 0
  }

  const revealDom = (range: Range, smooth: boolean) => {
    const view = scroller.current
    if (view === null) return
    end.current?.leave()
    revealRange(view, range, (top, next) => end.current?.show(top, next), smooth)
  }

  const expandFolded = async (match: FoldedFindMatch, query: string) => {
    const seq = ++seqRef.current
    const nonce = ++nonceRef.current
    revealingRef.current = true
    try {
      setFindReveal({ itemId: match.itemId, stepId: match.stepId, nonce })
      end.current?.leave()
      const root = scroller.current
      if (root === null) return
      await waitFor(() => revealMounted(root, match.itemId, match.stepId, query), REVEAL_MS, root)
      if (
        !mountedRef.current ||
        seq !== seqRef.current ||
        !stateRef.current.open ||
        stateRef.current.query !== query
      ) {
        return
      }
      await nextFrame()
      if (
        !mountedRef.current ||
        seq !== seqRef.current ||
        !stateRef.current.open ||
        stateRef.current.query !== query
      ) {
        return
      }
      const scan = scanWith(query)
      let index = -1
      for (let at = 0; at < scan.matches.length; at += 1) {
        const each = scan.matches[at]!
        if (
          each.kind === 'dom' &&
          each.itemId === match.itemId &&
          each.stepId === match.stepId &&
          each.occurrence === match.occurrence
        ) {
          index = at
          break
        }
      }
      if (index === -1) {
        for (let at = 0; at < scan.matches.length; at += 1) {
          const each = scan.matches[at]!
          if (each.kind === 'dom' && each.itemId === match.itemId && each.stepId === match.stepId) {
            index = at
            break
          }
        }
      }
      if (index === -1) {
        const previous = lastActiveRef.current
        const kept = previous === null ? -1 : findSameMatch(previous, scan.matches)
        setMatches(scan, kept)
        return
      }
      setMatches(scan, index)
      const dom = scan.matches[index]!
      if (dom.kind !== 'dom') return
      revealDom(dom.range, false)
      // Once the panel has finished opening, check again that the match stays in the safe band.
      const settle = () => {
        if (!mountedRef.current || seq !== seqRef.current || !stateRef.current.open) return
        const current = matchesRef.current[activeRef.current]
        if (current?.kind === 'dom') revealDom(current.range, false)
      }
      if (reducedMotion()) requestAnimationFrame(settle)
      else window.setTimeout(() => requestAnimationFrame(settle), REVEAL_SETTLE_MS)
    } finally {
      if (seq === seqRef.current) revealingRef.current = false
    }
  }

  const revealMatch = (index: number, smooth: boolean, scroll: boolean) => {
    const match = matchesRef.current[index]
    if (match === undefined) return
    if (match.kind === 'dom') {
      if (scroll) revealDom(match.range, smooth)
      return
    }
    void expandFolded(match, stateRef.current.query)
  }

  const backgroundReindex = () => {
    const { open, query } = stateRef.current
    if (!mountedRef.current || !open || revealingRef.current) return
    const scan = scanWith(query)
    if (findQuery(query) === '') {
      setMatches(scan, -1)
      return
    }
    const previous = activeRef.current >= 0 ? (matchesRef.current[activeRef.current] ?? null) : null
    let active = -1
    if (previous !== null) {
      const kept = findSameMatch(previous, scan.matches)
      if (kept !== -1) active = kept
      else if (scan.matches.length > 0) {
        active = Math.min(Math.max(activeRef.current, 0), scan.matches.length - 1)
      }
    } else if (scan.matches.length > 0) {
      active = pickInitial(scan.matches)
    }
    setMatches(scan, active)
  }

  const rememberState = (next: ChatFindState) => {
    stateRef.current = next
    remember(sessionId, next)
    setState(next)
  }

  const closeFind = (restoreFocus: boolean) => {
    pendingFocusRef.current = false
    seqRef.current += 1
    earlierSeqRef.current += 1
    revealingRef.current = false
    const current = stateRef.current
    rememberState({ open: false, query: current.query })
    matchesRef.current = []
    cappedRef.current = false
    activeRef.current = -1
    lastActiveRef.current = null
    setCounts({ count: 0, activeIndex: -1, capped: false })
    setFindReveal(null)
    setLoadingEarlier(false)
    loadingRef.current = false
    clearChatFindHighlights(sessionId)
    if (!restoreFocus) return
    const previous = previousFocusRef.current
    previousFocusRef.current = null
    const root = scroller.current?.closest<HTMLElement>('[data-chat-view]')
    if (previous !== null && previous.isConnected && root?.contains(previous)) {
      previous.focus({ preventScroll: true })
    } else {
      chatField(sessionId)?.focus({ preventScroll: true })
    }
  }

  const openFind = () => {
    const current = stateRef.current
    if (!current.open) {
      const root = scroller.current?.closest<HTMLElement>('[data-chat-view]')
      const active = document.activeElement
      previousFocusRef.current =
        active instanceof HTMLElement && root?.contains(active) ? active : null
    }
    const view = scroller.current
    const prefill = view === null ? null : selectionPrefill(view)
    const query = prefill !== null ? prefill : current.query
    rememberState({ open: true, query })
    pendingFocusRef.current = true
  }

  const step = (delta: number) => {
    if (!stateRef.current.open) return
    const matches = matchesRef.current
    if (matches.length === 0) return
    const next = stepIndex(activeRef.current, delta, matches.length)
    seqRef.current += 1
    revealingRef.current = false
    activeRef.current = next
    lastActiveRef.current = matches[next] ?? null
    setCounts({ count: matches.length, activeIndex: next, capped: cappedRef.current })
    applyHighlights()
    revealMatch(next, true, true)
  }

  const changeQuery = (query: string) => {
    rememberState({ open: true, query })
  }

  const loadEarlierFind = async () => {
    if (loadingRef.current) return
    const view = useChatViews.getState().views[sessionId]
    if (view === undefined || !viewHasEarlier(view)) return
    const earlierSeq = ++earlierSeqRef.current
    const root = scroller.current
    const beforeRows = view.content.rows?.length ?? 0
    const beforeIds = new Set<string>()
    root?.querySelectorAll('[data-find-item]').forEach((element) => {
      const id = element.getAttribute('data-find-item')
      if (id !== null) beforeIds.add(id)
    })
    const hadMatches = matchesRef.current.length > 0
    const previous = activeRef.current >= 0 ? (matchesRef.current[activeRef.current] ?? null) : null
    loadingRef.current = true
    setLoadingEarlier(true)
    loadEarlierRef.current()
    const more = await waitForMoreRows(sessionId, beforeRows)
    if (!mountedRef.current || earlierSeq !== earlierSeqRef.current) return
    if (more && root !== null) {
      await waitFor(
        () => {
          let seen = false
          for (const element of root.querySelectorAll('[data-find-item]')) {
            const id = element.getAttribute('data-find-item')
            if (id !== null && !beforeIds.has(id)) {
              seen = true
              break
            }
          }
          return seen
        },
        800,
        root,
      )
    }
    if (!mountedRef.current || earlierSeq !== earlierSeqRef.current) return
    loadingRef.current = false
    setLoadingEarlier(false)
    if (!more) {
      if (stateRef.current.open) toast.error(chatViewRef.current.find.earlierFailed)
      return
    }
    const { open, query } = stateRef.current
    if (!open) return
    const scan = scanWith(query)
    if (findQuery(query) === '') {
      setMatches(scan, -1)
      return
    }
    if (!hadMatches) {
      let active = -1
      for (let at = scan.matches.length - 1; at >= 0; at -= 1) {
        const match = scan.matches[at]!
        if (!beforeIds.has(match.itemId)) {
          active = at
          break
        }
      }
      if (active === -1 && scan.matches.length > 0) active = 0
      seqRef.current += 1
      revealingRef.current = false
      setMatches(scan, active)
      if (active !== -1) revealMatch(active, true, true)
      return
    }
    if (previous === null) {
      setMatches(scan, scan.matches.length > 0 ? pickInitial(scan.matches) : -1)
      return
    }
    const kept = findSameMatch(previous, scan.matches)
    const active =
      kept !== -1
        ? kept
        : scan.matches.length === 0
          ? -1
          : Math.min(Math.max(activeRef.current, 0), scan.matches.length - 1)
    setMatches(scan, active)
  }

  const handleKey = (event: FindKeyEvent): boolean => {
    if (!focused || overlayOpen) return false
    if (inDialog(event.target)) return false
    if (isComposing(event)) return false
    const current = stateRef.current
    const { key, altKey, shiftKey, metaKey, ctrlKey } = event
    const letter = key.toLowerCase()
    const primary = hasPrimaryModifier(event, api.primaryModifier)
    if (key === 'Escape' && !altKey && !shiftKey && !metaKey && !ctrlKey) {
      if (!current.open) return false
      event.preventDefault()
      event.stopPropagation()
      closeFind(true)
      return true
    }
    if (primary && !altKey && !shiftKey && letter === 'f') {
      event.preventDefault()
      event.stopPropagation()
      openFind()
      return true
    }
    if (!current.open) return false
    if (primary && !altKey && letter === 'g') {
      event.preventDefault()
      event.stopPropagation()
      step(shiftKey ? -1 : 1)
      return true
    }
    if (api.primaryModifier !== 'meta' && key === 'F3' && !altKey && !metaKey && !ctrlKey) {
      event.preventDefault()
      event.stopPropagation()
      step(shiftKey ? -1 : 1)
      return true
    }
    return false
  }

  const onInputKeyDown = (event: KeyboardEvent) => {
    if (composes(event)) return
    if (event.key !== 'Enter') return
    if (event.altKey || event.metaKey || event.ctrlKey) return
    event.preventDefault()
    event.stopPropagation()
    step(event.shiftKey ? -1 : 1)
  }

  const onBarMouseDown = (event: MouseEvent) => {
    const target = event.target
    if (target instanceof Element && target.closest('input') !== null) return
    // Keep keyboard focus in the find input when clicking buttons or the bar surface.
    event.preventDefault()
    if (
      !(target instanceof Element) ||
      target.closest('[data-testid="chat-find-close"]') === null
    ) {
      inputRef.current?.focus({ preventScroll: true })
    }
  }

  // Keep what handlers and async work read up to date with this render.
  useLayoutEffect(() => {
    stateRef.current = state
    modelsRef.current = models
    contextRef.current = { folder, words: chatView }
    chatViewRef.current = chatView
    loadEarlierRef.current = loadEarlier
  })
  useLayoutEffect(() => {
    latestRef.current = {
      scanWith,
      setMatches,
      revealMatch,
      backgroundReindex,
      pickInitial,
      handleKey,
    }
  })

  // Index again when the query changes, or the bar opens or shows again.
  useLayoutEffect(() => {
    if (!state.open) return
    const latest = latestRef.current!
    const restored = restoredRef.current
    restoredRef.current = false
    const query = state.query
    const found = latest.scanWith(query)
    if (findQuery(query) === '') {
      seqRef.current += 1
      revealingRef.current = false
      latest.setMatches(found, -1)
      return
    }
    const previous = lastActiveRef.current
    const kept = keepActiveIndex(previous, found.matches)
    const active = kept !== -1 ? kept : latest.pickInitial(found.matches)
    seqRef.current += 1
    revealingRef.current = false
    latest.setMatches(found, active)
    if (active === -1 || restored) return
    const match = found.matches[active]!
    if (match.kind === 'folded' || kept === -1) latest.revealMatch(active, true, true)
  }, [state.open, state.query])

  // Put the keyboard in the input when the user opens the bar or presses Mod+F again.
  useLayoutEffect(() => {
    if (!state.open || !pendingFocusRef.current) return
    pendingFocusRef.current = false
    const input = inputRef.current
    if (input === null) return
    input.focus({ preventScroll: true })
    input.select()
  }, [state])

  // Catch find shortcuts even when focus has fallen to document.body while this pane is focused.
  useEffect(() => {
    if (!focused || overlayOpen) return undefined
    const onWindowKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented) return
      const chatRoot = scroller.current?.closest('[data-chat-view]')
      const target = event.target
      if (target instanceof Node && chatRoot?.contains(target)) return
      if (
        target instanceof Element &&
        target !== document.body &&
        target !== document.documentElement
      ) {
        return
      }
      if (document.querySelector('[role="dialog"], [role="alertdialog"]') !== null) return
      latestRef.current?.handleKey(event)
    }
    window.addEventListener('keydown', onWindowKeyDown)
    return () => window.removeEventListener('keydown', onWindowKeyDown)
  }, [focused, overlayOpen, scroller])

  // Index again, without moving the viewport, as the conversation streams or changes.
  useEffect(() => {
    if (!state.open) return undefined
    const root = scroller.current
    if (root === null) return undefined
    let timer: number | null = null
    const observed = new WeakSet<Node>()
    const watchShadows = () => {
      for (const host of root.querySelectorAll('diffs-container')) {
        const shadow = host.shadowRoot
        if (shadow === null || observed.has(shadow)) continue
        observed.add(shadow)
        observer.observe(shadow, { childList: true, subtree: true, characterData: true })
      }
    }
    const schedule = () => {
      watchShadows()
      if (timer !== null) return
      timer = window.setTimeout(() => {
        timer = null
        latestRef.current?.backgroundReindex()
        watchShadows()
      }, REINDEX_MS)
    }
    const observer = new MutationObserver((records) => {
      if (records.some((record) => relevantMutation(record, root))) schedule()
    })
    scheduleRef.current = schedule
    observer.observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['data-open'],
    })
    watchShadows()
    return () => {
      observer.disconnect()
      if (timer !== null) window.clearTimeout(timer)
      scheduleRef.current = null
    }
  }, [state.open, scroller])

  // Index again when the conversation, its words or its folder change.
  useEffect(() => {
    if (!state.open) return
    scheduleRef.current?.()
    // The revision, words and folder are triggers, not read here.
    // oxlint-disable-next-line react/exhaustive-effect-dependencies
  }, [revision, state.open, folder, chatView])

  // Take the ranges out of the page and cancel pending async work as the chat unmounts.
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      seqRef.current += 1
      earlierSeqRef.current += 1
      revealingRef.current = false
      clearChatFindHighlights(sessionId)
    }
  }, [sessionId])

  return {
    handleKey,
    findReveal,
    open: state.open,
    query: state.query,
    matchCount: counts.count,
    activeIndex: counts.activeIndex,
    capped: counts.capped,
    loadingEarlier,
    inputRef,
    changeQuery,
    step,
    close: () => closeFind(true),
    loadEarlier: () => void loadEarlierFind(),
    onInputKeyDown,
    onBarMouseDown,
  }
}

/** The floating find bar over a conversation, with what it counts and the way to load earlier messages. */
export function FindBar({ find, hasEarlier }: { find: ChatFindController; hasEarlier: boolean }) {
  const { chatView, common } = useMessages()
  const { open, query, inputRef } = find
  if (!open) return null
  const trimmed = query.trim() !== ''
  return (
    <div
      role="search"
      aria-label={chatView.find.label}
      data-chat-find=""
      data-testid="chat-find"
      className="absolute top-3 right-4 z-20 w-80 max-w-[calc(100%-2rem)] rounded-xl bg-popover/95 text-popover-foreground shadow-md ring-1 ring-foreground/10 backdrop-blur-sm"
      onMouseDown={find.onBarMouseDown}
    >
      <div className="flex h-9 items-center gap-1 pr-1.5 pl-2.5">
        <Icon icon={Search01Icon} className="size-3.5 shrink-0 text-muted-foreground" />
        <input
          ref={inputRef}
          type="text"
          className="min-w-0 flex-1 bg-transparent text-[0.8125rem] outline-none placeholder:text-muted-foreground"
          value={query}
          onChange={(event) => find.changeQuery(event.target.value)}
          onKeyDown={find.onInputKeyDown}
          spellCheck={false}
          autoComplete="off"
          maxLength={200}
          placeholder={chatView.find.placeholder}
          aria-label={chatView.find.label}
          data-testid="chat-find-input"
        />
        {trimmed && (
          <span
            className={cn(
              'shrink-0 px-1 text-xs tabular-nums select-none',
              find.matchCount > 0 ? 'text-muted-foreground' : TEXT_COLORS.destructive,
            )}
            aria-live="polite"
            data-testid="chat-find-count"
          >
            {find.matchCount > 0
              ? chatView.find.count(
                  Math.max(0, find.activeIndex) + 1,
                  find.capped ? MAX_MATCHES : find.matchCount,
                  find.capped,
                )
              : chatView.find.noMatches}
          </span>
        )}
        <span className="mx-0.5 h-4 w-px shrink-0 bg-border" aria-hidden />
        <CardButton
          icon={ArrowUp01Icon}
          label={chatView.find.previous}
          keys={formatModShortcut({ shift: true, key: 'G' })}
          disabled={find.matchCount === 0}
          side="bottom"
          onClick={() => find.step(-1)}
          testId="chat-find-prev"
        />
        <CardButton
          icon={ArrowDown01Icon}
          label={chatView.find.next}
          keys={formatModShortcut({ key: 'G' })}
          disabled={find.matchCount === 0}
          side="bottom"
          onClick={() => find.step(1)}
          testId="chat-find-next"
        />
        <CardButton
          icon={Cancel01Icon}
          label={common.close}
          keys="Esc"
          side="bottom"
          onClick={() => find.close()}
          testId="chat-find-close"
        />
      </div>
      {hasEarlier && trimmed && (
        <div className="flex h-7.5 items-center justify-between gap-2 border-t px-2.5 text-xs text-muted-foreground">
          <span className="min-w-0 truncate" title={chatView.find.earlierNotSearched}>
            {chatView.find.earlierNotSearched}
          </span>
          <Button
            variant="ghost"
            size="xs"
            className="h-5.5 shrink-0 gap-1 px-1.5 text-xs text-foreground"
            disabled={find.loadingEarlier}
            onClick={find.loadEarlier}
            data-testid="chat-find-earlier"
          >
            {find.loadingEarlier && <Spinner className="size-3" />}
            {chatView.find.loadEarlier}
          </Button>
        </div>
      )}
    </div>
  )
}
