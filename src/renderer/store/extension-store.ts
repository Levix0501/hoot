import { create } from 'zustand'
import type { BrowserExtension, ExtensionButton } from '../../shared/browser-extensions'
import { messages } from '../../shared/i18n/messages'
import { api } from '../lib/api'
import { toast } from '../lib/toast'

/** The extensions of browser tabs. */
export interface ExtensionState {
  /** Whether pages can load, as the extensions that are on run. */
  ready: boolean
  /** The buttons of those that are on, by name. */
  buttons: readonly ExtensionButton[]
  /** Those there are, on or off, Hoot's own first; `null` until they were read (see `readExtensions`). */
  extensions: readonly BrowserExtension[] | null
}

export const useExtensionStore = create<ExtensionState>()(() => ({
  ready: false,
  buttons: [],
  extensions: null,
}))

let started = false

/** Runs the extensions that are on, as the first browser tab opens. */
export function startExtensions(): void {
  if (started) return
  started = true
  api.onExtensionButtonsChanged((buttons) => useExtensionStore.setState({ buttons }))
  void api
    .browserReady()
    .then(
      (buttons) => useExtensionStore.setState({ buttons }),
      (error: unknown) => console.error('Could not run the browser extensions:', error),
    )
    .finally(() => useExtensionStore.setState({ ready: true }))
}

/** How many times one was shown as on or off. */
let turns = 0

/** Reads which extensions there are, on or off: those the user has in Chrome now, too. */
export async function readExtensions(): Promise<void> {
  const before = turns
  const extensions = await api.listBrowserExtensions()
  // One turned on or off meanwhile shows as it is already.
  if (turns === before) useExtensionStore.setState({ extensions })
}

function show(id: string, on: boolean): void {
  turns += 1
  useExtensionStore.setState(({ extensions }) => ({
    extensions:
      extensions?.map((extension) => (extension.id === id ? { ...extension, on } : extension)) ??
      null,
  }))
}

/** Turns an extension on or off, which shows at once; where it cannot be, says why. */
export async function turnExtension({ id, name }: BrowserExtension, on: boolean): Promise<void> {
  show(id, on)
  const result = await api.turnBrowserExtension(id, on)
  if (result.ok) return
  show(id, !on)
  const { couldNotTurnOn, couldNotTurnOff } = messages().browser.extensions
  toast.error((on ? couldNotTurnOn : couldNotTurnOff)(name), { description: result.message })
}
