import path from 'node:path'

/**
 * The name of the program in a terminal's foreground, from the name node-pty
 * gives it, as VS Code's terminals take it: on Windows, the file's name
 * without its folder and extension; elsewhere, the last part of a path, or
 * what comes before the first space of anything else.
 */
export function programName(
  reported: string,
  platform: NodeJS.Platform = process.platform,
): string {
  if (platform === 'win32') return path.win32.parse(reported).name
  if (reported.startsWith('/')) return path.posix.basename(reported)
  const space = reported.indexOf(' ')
  return space === -1 ? reported : reported.slice(0, space)
}
