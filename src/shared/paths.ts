import { parseRemotePath } from './remote'

/**
 * A path as Hoot shows it: with the home directory written as `~` when the
 * path is in it, such as `~/code/hoot` or `~\code\hoot`, and in full
 * otherwise.
 */
export function displayPath(file: string, home: string): string {
  if (file === home) return '~'
  if (file.startsWith(`${home}/`) || file.startsWith(`${home}\\`)) {
    return `~${file.slice(home.length)}`
  }
  return file
}

/**
 * The last part of a folder's path, which names it, on any system: of a
 * folder of another computer's, the last part of its path there.
 */
export function folderName(folder: string): string {
  const own = parseRemotePath(folder)?.path ?? folder
  return own.split(/[\\/]/).findLast((part) => part !== '') ?? own
}
