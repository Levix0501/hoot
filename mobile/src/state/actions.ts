import { router } from 'expo-router'
import { Alert, Dimensions } from 'react-native'
import { create } from 'zustand'
import { messages } from '../../../src/shared/i18n/messages'
import { TERMINAL_FONT_SIZE } from '../terminal/terminal-view'
import type { ActionResult, TerminalSize } from './computer-client'
import { clientOf } from './hoot'
import {
  closedSessionsIn,
  mostPressing,
  openSessionsIn,
  type Place,
  type RowTarget,
} from './selectors'
import { useHoot } from './store'

/**
 * The size a session starts with, before its terminal on the phone says
 * what it has room for: about as many cells as the screen holds.
 */
export function startingSize(): TerminalSize {
  const { width, height } = Dimensions.get('window')
  return {
    cols: Math.max(20, Math.floor((width - 16) / (TERMINAL_FONT_SIZE * 0.6))),
    rows: Math.max(8, Math.floor((height - 240) / (TERMINAL_FONT_SIZE * 1.2))),
  }
}

export function showSession(computerId: string, sessionId: string): void {
  router.push({
    pathname: '/[computer]/[session]',
    params: { computer: computerId, session: sessionId },
  })
}

/** Shows the session an action started, or says why it did not. */
export function afterStart(computerId: string, result: ActionResult, failed: string): boolean {
  if (result.ok) {
    showSession(computerId, result.sessionId)
    return true
  }
  Alert.alert(failed, result.message)
  return false
}

/** Opens what a row shows: its session, or a saved session or chat, continuing its conversation. */
export async function openRow(computerId: string, target: RowTarget): Promise<void> {
  const client = clientOf(computerId)
  if (client === undefined) return
  if (target.kind === 'session') {
    showSession(computerId, target.id)
    return
  }
  const result =
    target.kind === 'saved'
      ? await client.openSaved(target.id, startingSize())
      : await client.openChat(target.id, startingSize())
  afterStart(computerId, result, messages().sessions.couldNotOpen)
}

/**
 * Shows the sheet that starts a session: in a project's own folder or one of
 * its worktrees, or, without a project, a chat. With `fromTabs`, the page of
 * the place's sessions shows the session it starts (see `useNextTab`).
 */
export function newSessionSheet(
  computerId: string,
  root: string | null,
  worktreePath: string | null,
  fromTabs = false,
): void {
  router.push({
    pathname: '/[computer]/new',
    params: {
      computer: computerId,
      ...(root === null ? {} : { root }),
      ...(worktreePath === null ? {} : { worktree: worktreePath }),
      ...(fromTabs ? { tabs: '1' } : {}),
    },
  })
}

/** The session the page of a place's sessions shows next: one started from its tabs' `+`. */
export const useNextTab = create<{ sessionId: string | null }>(() => ({ sessionId: null }))

/**
 * Opens one of a place's sessions, as a click on its row does on the
 * desktop: the most pressing of those open, or else the one opened last.
 * Without any, it starts one, unless the folder is missing.
 */
export async function openPlace(computerId: string, place: Place): Promise<void> {
  const view = useHoot.getState().views[computerId]
  if (view === undefined) return
  const open = mostPressing(view, openSessionsIn(view, place))
  if (open !== undefined) {
    showSession(computerId, open.info.id)
    return
  }
  if (view.link !== 'connected') return
  const latest = closedSessionsIn(view, place)[0]
  if (latest !== undefined) await openRow(computerId, { kind: 'saved', id: latest.id })
  else if (!place.missing) newSessionSheet(computerId, place.root, place.path)
}
