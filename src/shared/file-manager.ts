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

/**
 * What the settings call the computer Hoot runs on, on `platform` (a
 * `process.platform` value): This Mac on macOS, This PC on Windows, This
 * Computer elsewhere.
 */
export function thisComputerName(platform: string): string {
  if (platform === 'darwin') return 'This Mac'
  return platform === 'win32' ? 'This PC' : 'This Computer'
}
