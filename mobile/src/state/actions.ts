import { router } from 'expo-router'
import { Alert, Dimensions } from 'react-native'
import { TERMINAL_FONT_SIZE } from '../terminal/terminal-view'
import type { ActionResult, TerminalSize } from './computer-client'
import { clientOf } from './hoot'
import type { RowTarget } from './selectors'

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
  afterStart(computerId, result, 'Could not open the session.')
}
