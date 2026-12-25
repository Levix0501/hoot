import { BROWSER_SKILL, notesParts, pasteSafe } from '../../shared/browser'
import { BrowserMessage } from '../../shared/browser-page'
import { folderKey } from '../../shared/files'
import { messages } from '../../shared/i18n/messages'
import {
  getSessionTerminal,
  layoutIn,
  shownSessionName,
  useAppStore,
  type UiSession,
} from '../store/app-store'
import { browserTabOf, useBrowserStore, webviewOf } from '../store/browser-store'
import { useBuiltins } from '../store/builtins-store'
import { browserTab, neighborPane, paneOf, sessionTab } from '../store/pane-layout'
import { tabKey, tabStrip } from '../store/session-order'
import { api } from './api'
import { sessionState } from './session-state'
import { toast } from './toast'

/** How long the Enter that sends what was pasted waits after the paste, as a person's would. */
const ENTER_DELAY_MS = 50

/** How long a new session's agent is waited for to be ready for the notes. */
const READY_TIMEOUT_MS = 120_000

function sessionOf(id: string): UiSession | undefined {
  return useAppStore.getState().sessions.find((session) => session.id === id)
}

function nameOf(session: UiSession): string {
  return shownSessionName(useAppStore.getState(), session)
}

/** Says the session waits for an answer, which it gets before anything else. */
function answerFirst(session: UiSession): void {
  toast.info(messages().browser.answerFirst(nameOf(session)), {
    action: {
      label: messages().browser.showSession,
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
 * address, and for each note its element and what the note says (see
 * `notesParts`), each piece pasted after the other before the Enter. An
 * agent that works takes them up as it does a message typed then (Claude
 * Code adds them to its turn). Nothing is sent to a session waiting for the
 * user's answer, which Enter would give, and the notes stay. Once sent,
 * they leave the page, and the session shows beside the page when it is in
 * another pane.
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
    toast.error(messages().browser.notReadyForNotes(nameOf(session)))
    return
  }
  const { update } = useBrowserStore.getState()
  update(tabId, { sending: true })
  try {
    // Codex cannot be given the skill that tells the other agents of hoot's
    // browser commands, so the notes do, unless the user uninstalled it.
    const hint = session.toolId === 'codex' && browserSkillInstalled()
    for (const part of notesParts(tab.url, tab.notes, hint)) paste(sessionId, part)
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

/** Shows a session that was sent notes beside the page, when it has its tab in another pane. */
function showSent(tabId: string, session: UiSession): void {
  const tab = browserTabOf(tabId)
  if (tab === undefined) return
  const state = useAppStore.getState()
  const strip = tabStrip(tab.folder)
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
 * Starts a session of an agent, by its id, in the folder of a browser tab,
 * and sends it the tab's notes once it is ready: beside the page, in the pane
 * next to the page's, or in a new one split off its left side.
 */
export async function sendNotesToNewSession(tabId: string, agentId: string): Promise<void> {
  const tab = browserTabOf(tabId)
  if (tab === undefined || tab.notes.length === 0) return
  const app = useAppStore.getState()
  const before = new Set(app.sessions.map((session) => session.id))
  const strip = tabStrip(tab.folder)
  const layout = layoutIn(app, strip)
  const page = layout === null ? null : paneOf(layout, browserTab(tabId))
  const beside =
    layout === null || page === null
      ? null
      : (neighborPane(layout, page, 'left') ?? neighborPane(layout, page, 'right'))
  const start = () =>
    app.newWorktreeSession(tab.folder.projectRoot, tab.folder.worktreePath, agentId)
  if (beside !== null) app.startInPane(strip, beside, start)
  else await start()
  const found = () =>
    useAppStore
      .getState()
      .sessions.find(
        (session) => !before.has(session.id) && folderKey(session) === folderKey(tab.folder),
      )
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
    useAppStore.getState().splitWithTab(strip, sessionTab(tabKey(added)), page, 'left')
  }
  if (await whenReady(added.id)) await sendNotes(tabId, added.id)
  else if (sessionOf(added.id)?.status !== 'exited') {
    toast.error(messages().browser.notReadyForNotes(nameOf(added)))
  }
}
