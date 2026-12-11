import { WebLinksAddon } from '@xterm/addon-web-links'
import type { Terminal } from '@xterm/xterm'
import { hasPrimaryModifier } from '../../shared/shortcuts'
import { api } from '../lib/api'

/**
 * Opens a link clicked in a session's terminal in the default browser when the
 * click holds ⌘ on macOS or Ctrl on Windows, as in VS Code's terminal. A plain
 * click on a link selects text or reaches the program, as anywhere else.
 */
function openLink(event: MouseEvent, uri: string): void {
  if (hasPrimaryModifier(event, api.primaryModifier)) api.openExternalLink(uri)
}

/**
 * Opens the http and https links in a session's terminal with `openLink`:
 * those a program marks as links with OSC 8, as Claude Code does, and web
 * addresses in plain text. xterm.js's own handler for OSC 8 links would ask in
 * a dialog and then call `window.open`, which the main process refuses.
 */
export function connectLinks(terminal: Terminal): void {
  terminal.options.linkHandler = { activate: openLink }
  terminal.loadAddon(new WebLinksAddon(openLink))
}
