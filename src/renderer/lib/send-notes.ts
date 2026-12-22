import { BROWSER_SKILL, notesParts, pasteSafe } from '../../shared/browser'
import { BrowserMessage, type PageNote, type ViewRect } from '../../shared/browser-page'
import { catalogModelOf, findProvider } from '../../shared/providers'
import { isRemotePath } from '../../shared/remote'
import { CODING_TOOL_IDS, type CodingToolId } from '../../shared/tools'
import {
  getSessionTerminal,
  layoutIn,
  shownSessionName,
  useAppStore,
  type AppState,
  type UiSession,
} from '../store/app-store'
import {
  browserTabOf,
  useBrowserStore,
  webviewOf,
  type WebviewElement,
} from '../store/browser-store'
import { useBuiltins } from '../store/builtins-store'
import { browserTab, neighborPane, paneOf, sessionTab } from '../store/pane-layout'
import { tabKey, tabStrip } from '../store/session-order'
import { api } from './api'
import { sessionState } from './session-state'
import { toast } from './toast'

/** How long the Enter that sends what was pasted waits after the paste, as a person's would. */
const ENTER_DELAY_MS = 50

/**
 * How long the paste after a picture's path waits: Claude Code reads the
 * picture first, and puts it where it was pasted only when nothing else was
 * pasted meanwhile.
 */
const PICTURE_DELAY_MS = 100

/** How long a new session's agent is waited for to be ready for the notes. */
const READY_TIMEOUT_MS = 120_000

let lastRequest = 0

/** Answers of browser tabs' pages to the window's requests, by request. */
const pending = new Map<number, (value: unknown) => void>()

/** A page answered a request of the window's (see `BrowserMessage.reply`). */
export function pageReplied(request: unknown, value: unknown): void {
  if (typeof request !== 'number') return
  pending.get(request)?.(value)
  pending.delete(request)
}

/** Asks a browser tab's page something, and waits for its answer: `null` if none comes in time. */
function ask(webview: WebviewElement, channel: string, ...args: unknown[]): Promise<unknown> {
  lastRequest += 1
  const request = lastRequest
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pending.delete(request)
      resolve(null)
    }, 5_000)
    pending.set(request, (value) => {
      clearTimeout(timer)
      resolve(value)
    })
    void webview.send(channel, request, ...args).catch(() => {
      pending.delete(request)
      clearTimeout(timer)
      resolve(null)
    })
  })
}

function isViewRect(value: unknown): value is ViewRect {
  return (
    typeof value === 'object' &&
    value !== null &&
    ['x', 'y', 'width', 'height'].every(
      (key) => typeof (value as Record<string, unknown>)[key] === 'number',
    )
  )
}

/**
 * Whether a session's agent is given pictures: an agent on this computer
 * whose model takes images, as models.dev tells, or whose model it does not
 * tell of, as of an agent on its own configuration, whose models do.
 */
export function takesPictures(
  state: Pick<AppState, 'chats' | 'savedSessions' | 'providers' | 'modelCatalogs'>,
  session: UiSession,
): boolean {
  if (isRemotePath(session.projectRoot)) return false
  if (!(CODING_TOOL_IDS as readonly string[]).includes(session.toolId)) return false
  const conversation =
    session.chatId !== null
      ? state.chats.find((chat) => chat.id === session.chatId)
      : session.savedSessionId !== null
        ? state.savedSessions.find((saved) => saved.id === session.savedSessionId)
        : undefined
  const agentId = conversation?.agentId ?? session.agentId
  const agent = state.providers?.agents.find((candidate) => candidate.id === agentId)
  const model = conversation?.model ?? agent?.model ?? null
  const providerId = conversation?.providerId ?? session.providerId ?? agent?.providerId ?? null
  if (model === null || providerId === null) return true
  const provider = findProvider(state.providers?.providers ?? [], providerId)
  if (provider === undefined) return true
  const info = catalogModelOf(state.modelCatalogs, session.toolId as CodingToolId, provider, model)
  return info?.input === undefined || info.input.includes('image')
}

/**
 * Takes a picture of each note's element as the page shows it, saved where
 * the session's agent is given it, and gives their paths by note (`null`
 * for a note whose element is no longer in the page). The page is put back
 * as it was afterwards.
 */
async function takePictures(
  webview: WebviewElement,
  notes: readonly PageNote[],
  sessionId: string,
): Promise<(string | null)[]> {
  const pictures: (string | null)[] = []
  try {
    for (const note of notes) {
      const rect = await ask(webview, BrowserMessage.frameNote, note.id)
      pictures.push(
        isViewRect(rect)
          ? await api.saveBrowserPicture(webview.getWebContentsId(), rect, sessionId)
          : null,
      )
    }
  } finally {
    await ask(webview, BrowserMessage.frameNote, null)
  }
  return pictures
}

function sessionOf(id: string): UiSession | undefined {
  return useAppStore.getState().sessions.find((session) => session.id === id)
}

function nameOf(session: UiSession): string {
  return shownSessionName(useAppStore.getState(), session)
}

/** Says the session waits for an answer, which it gets before anything else. */
function answerFirst(session: UiSession): void {
  toast.info(`Answer “${nameOf(session)}” first`, {
    action: {
      label: 'Show',
      onClick: () => useAppStore.getState().selectSession(session.id),
    },
  })
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** Writes text into a session's terminal as a paste would, for its agent to take as one piece. */
function paste(sessionId: string, text: string): void {
  api.writeSession(sessionId, `\u001b[200~${pasteSafe(text).replace(/\n/g, '\r')}\u001b[201~`)
}

/** Whether the user has the skill of hoot's browser commands installed. */
function browserSkillInstalled(): boolean {
  const skills = useBuiltins.getState().builtins?.skills ?? []
  return skills.some((skill) => skill.name === BROWSER_SKILL && skill.installed)
}

/**
 * Sends the notes of a browser tab's page to the agent of a session, as
 * though the user typed them into its terminal and pressed Enter: the
 * address, and for each note its element, with a picture of it for an agent
 * whose model takes pictures (see `notesParts`), and what the note says,
 * each piece pasted after the other before the Enter. An agent that works
 * takes them up as it does a message typed then (Claude Code adds them to
 * its turn). Nothing is sent to a session waiting for the user's answer,
 * which Enter would give, and the notes stay. Once sent, they leave the
 * page, and the session shows beside the page when it is in another pane.
 */
export async function sendNotes(tabId: string, sessionId: string): Promise<void> {
  const tab = browserTabOf(tabId)
  const webview = webviewOf(tabId)
  const session = sessionOf(sessionId)
  if (tab === undefined || webview === undefined || session === undefined) return
  if (tab.sending || tab.notes.length === 0) return
  if (session.status === 'exited') return
  if (sessionState(session) === 'waiting') {
    answerFirst(session)
    return
  }
  const terminal = getSessionTerminal(sessionId)?.terminal
  if (terminal === undefined || !terminal.modes.bracketedPasteMode) {
    toast.error(`“${nameOf(session)}” is not ready for notes yet.`)
    return
  }
  const { update } = useBrowserStore.getState()
  update(tabId, { sending: true })
  try {
    const notes = tab.notes
    const pictures = takesPictures(useAppStore.getState(), session)
      ? await takePictures(webview, notes, sessionId)
      : []
    // Codex cannot be given the skill that tells the other agents of hoot's
    // browser commands, so the notes do, unless the user uninstalled it.
    const hint = session.toolId === 'codex' && browserSkillInstalled()
    for (const part of notesParts(tab.url, notes, pictures, hint)) {
      if (part.kind === 'text') paste(sessionId, part.text)
      else {
        paste(sessionId, part.path)
        await wait(PICTURE_DELAY_MS)
      }
    }
    await wait(ENTER_DELAY_MS)
    const now = sessionOf(sessionId)
    if (now === undefined || now.status === 'exited') return
    // What was pasted stays in its input, for the user to send once they answered.
    if (sessionState(now) === 'waiting') {
      answerFirst(now)
      return
    }
    api.writeSession(sessionId, '\r')
    void webview.send(BrowserMessage.clearNotes).catch(() => undefined)
    update(tabId, { notes: [], annotating: false })
    showSent(tabId, now)
  } finally {
    useBrowserStore.getState().update(tabId, { sending: false })
  }
}

/**
 * Shows a session that was sent notes beside the page, when it is in
 * another pane of the page's row, which every session sent notes is in.
 */
function showSent(tabId: string, session: UiSession): void {
  const tab = browserTabOf(tabId)
  if (tab === undefined) return
  const state = useAppStore.getState()
  const strip = tab.strip
  const layout = layoutIn(state, strip)
  const own = layout === null ? null : paneOf(layout, sessionTab(tabKey(session)))
  const page = layout === null ? null : paneOf(layout, browserTab(tabId))
  if (own !== null && own !== page) state.selectTab(strip, sessionTab(tabKey(session)), false)
}

/** Waits until a new session's agent is ready to be sent text: started, taking pastes, at rest. */
function whenReady(sessionId: string): Promise<boolean> {
  const ready = () => {
    const session = sessionOf(sessionId)
    if (session === undefined || session.status === 'exited') return false
    const state = sessionState(session)
    return (
      getSessionTerminal(sessionId)?.terminal.modes.bracketedPasteMode === true &&
      (state === 'idle' || state === 'done')
    )
  }
  return new Promise((resolve) => {
    const started = Date.now()
    const check = () => {
      const session = sessionOf(sessionId)
      if (session === undefined || session.status === 'exited') resolve(false)
      else if (ready()) resolve(true)
      else if (Date.now() - started > READY_TIMEOUT_MS) resolve(false)
      else setTimeout(check, 200)
    }
    check()
  })
}

/**
 * Starts a session of an agent, by its id, in the row of a browser tab, and
 * sends it the tab's notes once it is ready: beside the page, in the pane
 * next to the page's, or in a new one split off its left side.
 */
export async function sendNotesToNewSession(tabId: string, agentId: string): Promise<void> {
  const tab = browserTabOf(tabId)
  if (tab === undefined || tab.notes.length === 0) return
  const app = useAppStore.getState()
  const before = new Set(app.sessions.map((session) => session.id))
  const layout = layoutIn(app, tab.strip)
  const page = layout === null ? null : paneOf(layout, browserTab(tabId))
  const beside =
    layout === null || page === null
      ? null
      : (neighborPane(layout, page, 'left') ?? neighborPane(layout, page, 'right'))
  const start = () =>
    tab.folder === null
      ? app.newChat(agentId)
      : app.newWorktreeSession(tab.folder.projectRoot, tab.folder.worktreePath, agentId)
  if (beside !== null) app.startInPane(tab.strip, beside, start)
  else await start()
  const found = () =>
    useAppStore
      .getState()
      .sessions.find((session) => !before.has(session.id) && tabStrip(session) === tab.strip)
  const added = await new Promise<UiSession | undefined>((resolve) => {
    const startedAt = Date.now()
    const look = () => {
      const session = found()
      if (session !== undefined || Date.now() - startedAt > 10_000) resolve(session)
      else setTimeout(look, 50)
    }
    look()
  })
  if (added === undefined) return
  if (beside === null && page !== null) {
    useAppStore.getState().splitWithTab(tab.strip, sessionTab(tabKey(added)), page, 'left')
  }
  if (await whenReady(added.id)) await sendNotes(tabId, added.id)
  else if (sessionOf(added.id)?.status !== 'exited') {
    toast.error(`“${nameOf(added)}” is not ready for notes yet.`)
  }
}
