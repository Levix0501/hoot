import { pasteSafe } from '../../shared/browser'
import { messages } from '../../shared/i18n/messages'
import { getSessionTerminal, useAppStore } from '../store/app-store'
import { api } from './api'
import { toast } from './toast'

/** How long the shell of a new terminal is waited for to take what is pasted in it, in milliseconds. */
const READY_MS = 5_000

/** Whether the shell of a new terminal takes a paste as one text, once it says so, or does not for long. */
async function takesPastes(sessionId: string): Promise<boolean> {
  const until = Date.now() + READY_MS
  while (Date.now() < until) {
    const terminal = getSessionTerminal(sessionId)?.terminal
    const session = useAppStore.getState().sessions.find(({ id }) => id === sessionId)
    if (terminal === undefined || session === undefined || session.status === 'exited') return false
    if (terminal.modes.bracketedPasteMode) return true
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  return false
}

/**
 * Opens a terminal beside a session, with a command written at its prompt for
 * the user to run. A shell that does not take a paste as one text would run
 * each line of a longer command at once: that one is copied instead.
 */
export async function writeInTerminal(sessionId: string, command: string): Promise<void> {
  const id = useAppStore.getState().newTerminalBeside(sessionId)
  if (id === null) return
  const text = pasteSafe(command).trim()
  if (await takesPastes(id)) {
    api.writeSession(id, `\u001b[200~${text.replace(/\n/g, '\r')}\u001b[201~`)
  } else if (!text.includes('\n')) api.writeSession(id, text)
  else {
    api.writeClipboardText(text)
    toast.info(messages().chatView.card.commandCopied)
  }
}
