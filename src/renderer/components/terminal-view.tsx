import { memo, useEffect, useLayoutEffect, useRef } from 'react'
import { isRemotePath, parseRemotePath } from '../../shared/remote'
import { api } from '../lib/api'
import { rich, useMessages } from '../lib/messages'
import {
  rightSideSlide,
  rightSideSlideEnded,
  sidebarSlide,
  sidebarSlideEnded,
} from '../lib/sidebar-slide'
import {
  fitShownTerminal,
  getSessionTerminal,
  leaveShownTerminal,
  useAppStore,
} from '../store/app-store'
import { useRemoteStore } from '../store/remote-store'
import { droppedPathsText } from '../terminal/dropped-paths'
import { drawWithWebgl } from '../terminal/webgl-renderer'

/** Sessions whose process start has been requested, so it is requested only once. */
const launchedSessions = new Set<string>()

/** Whether the sidebar's edge, or a handle between the main area's cards, is held. */
function edgeHeld(): boolean {
  const { sidebarResizing, paneResizing } = useAppStore.getState()
  return sidebarResizing || paneResizing
}

/**
 * Whether the terminal's size is changing: while an edge is held (see
 * `edgeHeld`), and while the sidebar or the main area's right side slides.
 */
function sidebarMoving(): boolean {
  return edgeHeld() || sidebarSlide().length > 0 || rightSideSlide().length > 0
}

/** Resolves once the edge held is let go of. */
function edgeReleased(): Promise<void> {
  return new Promise((resolve) => {
    const unsubscribe = useAppStore.subscribe(() => {
      if (edgeHeld()) return
      unsubscribe()
      resolve()
    })
  })
}

/** Resolves once the terminal's size has stopped changing. */
async function sidebarSettled(): Promise<void> {
  while (sidebarMoving()) {
    if (edgeHeld()) await edgeReleased()
    else if (sidebarSlide().length > 0) await sidebarSlideEnded()
    else await rightSideSlideEnded()
  }
}

/**
 * Whether what is dragged over a session's terminal can be dropped on it:
 * files or folders, while the session's process runs on this computer,
 * where their paths are.
 */
function canDropFiles(sessionId: string, event: React.DragEvent): boolean {
  if (!event.dataTransfer.types.includes('Files')) return false
  const session = useAppStore.getState().sessions.find((entry) => entry.id === sessionId)
  return session?.status === 'running' && !isRemotePath(session.projectRoot)
}

/**
 * The name of the other computer a session runs on while that computer is
 * offline; `null` otherwise.
 */
function useOfflineComputer(sessionId: string): string | null {
  const root = useAppStore((state) => {
    const session = state.sessions.find((entry) => entry.id === sessionId)
    return session?.offline === true ? session.projectRoot : null
  })
  return useRemoteStore((state) => {
    const remote = root === null ? null : parseRemotePath(root)
    if (remote === null) return null
    return state.remote?.computers.find(({ id }) => id === remote.computerId)?.name ?? null
  })
}

/**
 * Shows a session's terminal, which exists for as long as the session: it is
 * moved here when the session is shown and keeps receiving output while it is not.
 * Files and folders dropped on it, as from Finder, reach its program as
 * their paths, pasted as a terminal application pastes them: an agent that
 * reads pastes, as Claude Code, Codex and OpenCode do, takes a dropped
 * picture as an attachment. It takes the keyboard focus as it shows, and as
 * its pane becomes the focused one, while `focused`. While the other
 * computer a session runs on is offline, the terminal is dimmed under that
 * computer's name and sends the session nothing, though its text can still
 * be scrolled and selected. While something lies over it (`covered`), it goes
 * on, but takes neither the keyboard nor the pointer.
 */
export const TerminalView = memo(function TerminalView({
  sessionId,
  focused,
  covered = false,
}: {
  sessionId: string
  focused: boolean
  covered?: boolean
}) {
  const t = useMessages()
  const hostRef = useRef<HTMLDivElement>(null)
  // Whether it takes the focus as it shows, read by the layout effect below.
  const focusedRef = useRef(focused)
  useLayoutEffect(() => {
    focusedRef.current = focused
  }, [focused])
  const offline = useOfflineComputer(sessionId)

  const allowDrop = (event: React.DragEvent) => {
    if (!canDropFiles(sessionId, event)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  }

  const drop = (event: React.DragEvent) => {
    if (!canDropFiles(sessionId, event)) return
    event.preventDefault()
    const terminal = getSessionTerminal(sessionId)?.terminal
    const paths = Array.from(event.dataTransfer.files, (file) => api.pathForFile(file))
    const text = droppedPathsText(paths, api.droppedPathQuoting)
    if (!terminal || text === '') return
    // As a paste, in brackets when the program asked for them, so that it
    // can tell the paths from typed text.
    terminal.paste(text)
    terminal.focus()
  }

  // A layout effect: the terminal is in place and fitted before the window
  // paints, and the terminal shown before has given up its WebGL renderer
  // before this one takes one.
  useLayoutEffect(() => {
    const host = hostRef.current
    const sessionTerminal = getSessionTerminal(sessionId)
    if (!host || !sessionTerminal) return
    const { terminal } = sessionTerminal
    if (!terminal.element) terminal.open(host)
    else if (terminal.element.parentElement !== host) host.append(terminal.element)
    const fit = () => fitShownTerminal(sessionId)
    const renderer = drawWithWebgl(sessionTerminal, fit)
    // Fill the area, which may have changed size while the session was not
    // shown; the session's computer counts this pane from now on.
    fit()
    // While the sidebar or the main area's right side slides in or out, or an
    // edge is dragged, the area changes size on every frame: the grid keeps
    // its size until they are in place, then takes the area's new size at
    // once, so that its program redraws once.
    let shown = true
    let waiting = false
    const observer = new ResizeObserver(() => {
      if (!sidebarMoving()) {
        fit()
        return
      }
      if (waiting) return
      waiting = true
      void sidebarSettled().then(() => {
        waiting = false
        if (shown) fit()
      })
    })
    observer.observe(host)

    const session = useAppStore.getState().sessions.find((entry) => entry.id === sessionId)
    if (session?.status === 'starting' && !launchedSessions.has(sessionId)) {
      launchedSessions.add(sessionId)
      void useAppStore.getState().launchSession(sessionId, terminal.cols, terminal.rows)
    }
    if (focusedRef.current) terminal.focus()

    return () => {
      shown = false
      observer.disconnect()
      renderer.dispose()
      leaveShownTerminal(sessionId)
    }
  }, [sessionId])

  // A pane that becomes the focused one gives its terminal the focus, as
  // does the focused one's once its computer is back.
  useEffect(() => {
    if (focused && offline === null) getSessionTerminal(sessionId)?.terminal.focus()
  }, [focused, offline, sessionId])

  return (
    // The padding keeps the text clear of the main area's edges; the
    // scrollbar takes the right side, so less is left there. Isolated, for
    // the terminal's layers, its scrollbar's among them, not to show through
    // what lies over it.
    <div
      className="relative isolate min-h-0 flex-1 bg-background pt-3 pr-1.5 pb-3 pl-3.5"
      inert={covered}
      data-testid="terminal-area"
      onDragEnter={allowDrop}
      onDragOver={allowDrop}
      onDrop={drop}
    >
      <div ref={hostRef} className="size-full" data-testid="terminal" />
      {offline !== null && (
        <div
          className="pointer-events-none absolute inset-0 flex items-center justify-center bg-background/60"
          data-testid="terminal-offline"
        >
          <span className="text-sm text-muted-foreground">
            {rich(t.sessions.offline(<span data-user-text="">{offline}</span>))}
          </span>
        </div>
      )}
    </div>
  )
})
