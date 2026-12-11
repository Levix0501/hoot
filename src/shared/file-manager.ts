/**
 * The app that shows the files and folders on `platform` (a `process.platform`
 * value), by the name buttons and menus give it, as in Show in Finder: File
 * Explorer on Windows, Finder on macOS.
 */
export function fileManagerName(platform: string): string {
  return platform === 'win32' ? 'File Explorer' : 'Finder'
}

/**
 * Where deleted files go on `platform` (a `process.platform` value), by the
 * name buttons give it, as in Move to Trash: the Recycle Bin on Windows, the
 * Trash elsewhere.
 */
export function trashName(platform: string): string {
  return platform === 'win32' ? 'Recycle Bin' : 'Trash'
}
