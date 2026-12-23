import { messages } from './i18n/messages'

/**
 * The app that shows the files and folders on `platform` (a `process.platform`
 * value), by the name buttons and menus give it, as in Show in Finder: File
 * Explorer on Windows, Finder on macOS.
 */
export function fileManagerName(platform: string): string {
  const { fileExplorer, finder } = messages().system
  return platform === 'win32' ? fileExplorer : finder
}

/**
 * Where deleted files go on `platform` (a `process.platform` value), by the
 * name buttons give it, as in Move to Trash: the Recycle Bin on Windows, the
 * Trash elsewhere.
 */
export function trashName(platform: string): string {
  const { recycleBin, trash } = messages().system
  return platform === 'win32' ? recycleBin : trash
}

/**
 * What the settings call the computer Hoot runs on, on `platform` (a
 * `process.platform` value): This Mac on macOS, This PC on Windows, This
 * Computer elsewhere.
 */
export function thisComputerName(platform: string): string {
  const { thisComputer, thisMac, thisPc } = messages().system
  if (platform === 'darwin') return thisMac
  return platform === 'win32' ? thisPc : thisComputer
}
