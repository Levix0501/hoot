/**
 * The preload script of the pages and service workers of the extensions that
 * browser tabs run (see `ExtensionBridge`): it adds what Electron lacks of
 * `chrome` (see `installApis`).
 */
import { contextBridge, ipcRenderer } from 'electron'
import { EXTENSION_NAMESPACES, ExtensionMessage, type ApiReply } from '../shared/extension-apis'
import { installApis, type ApiBridge } from './install-apis'

/**
 * How often a call is made again that came before the main process answers a
 * service worker that starts, which it hears of only as it does.
 */
const MAX_TRIES = 200

async function invoke(channel: string, ...args: unknown[]): Promise<unknown> {
  for (let tries = 1; ; tries += 1) {
    try {
      return await ipcRenderer.invoke(channel, ...args)
    } catch (error) {
      if (tries === MAX_TRIES || !String(error).includes('No handler registered')) throw error
    }
  }
}

let hear: ((name: string, args: unknown[]) => void) | null = null
ipcRenderer.on(
  ExtensionMessage.event,
  (_event, name: string, args: unknown[], token: string | null) => {
    if (token !== null) ipcRenderer.send(ExtensionMessage.heard, token)
    hear?.(name, args)
  },
)
const bridge: ApiBridge = {
  call: (name, args) => invoke(ExtensionMessage.call, name, args) as Promise<ApiReply>,
  listen: (name, listening) => {
    invoke(ExtensionMessage.listen, name, listening).catch(() => undefined)
  },
  onEvent: (listener) => {
    hear = listener
  },
  rulesReady: () => {
    invoke(ExtensionMessage.rulesReady).catch(() => undefined)
  },
}
contextBridge.executeInMainWorld({ func: installApis, args: [EXTENSION_NAMESPACES, bridge] })
