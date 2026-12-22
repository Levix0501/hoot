import fs from 'node:fs/promises'
import nodePath from 'node:path'
import { fileURLToPath } from 'node:url'
import { parentPath, type FoundFile } from '../../shared/files'
import { displayPath } from '../../shared/paths'
import { entryIn, namedFilePath } from './file-places'

/** A path in quotes or backticks, as one with spaces is written: `'My Notes.md'`. */
const QUOTED = /^(['"`])(.*)\1$/

/** The line and the column a program prints after a path: `badge.tsx:12:3`. */
const POSITION = /:\d+(?::\d+)?$/

/**
 * The paths a text that was typed or pasted may name, as it was copied, the
 * likeliest first: its first line, without quotes around it, or the path of
 * a `file://` address; where `\` separates no folders, also without those a
 * shell writes before spaces and the like (`My\ Notes.md`); and each without
 * a line and a column after it.
 */
export function namedPaths(text: string, path: typeof nodePath = nodePath): string[] {
  const line = text.trim().split(/\r?\n/, 1)[0]!.trim()
  const quoted = QUOTED.exec(line)?.[2]
  const plain = quoted ?? line
  const paths = [plain]
  if (/^file:\/\//i.test(plain)) {
    try {
      paths.unshift(fileURLToPath(plain, { windows: path.sep === '\\' }))
    } catch {
      // Not the address of a file here, as one on another computer.
    }
  } else if (quoted === undefined && path.sep !== '\\') {
    paths.push(plain.replace(/\\(.)/g, '$1'))
  }
  return [...new Set([...paths, ...paths.map((named) => named.replace(POSITION, ''))])]
}

/**
 * The file that a path typed or pasted leads to from the folder `folder`: a
 * full path, one from the home folder `home` (`~/…`), or one from the folder
 * itself (see `namedPaths`). A file in the folder is given as the panel names
 * its entries, one outside by its full path, each as it is written on disk.
 * `null` when there is no such file.
 */
export async function findFile(
  folder: string,
  text: string,
  home: string,
): Promise<FoundFile | null> {
  for (const named of namedPaths(text)) {
    if (named === '' || named.includes('\0')) continue
    const file = namedFilePath(named, folder, home)
    if (file === null) continue
    const stats = await fs.stat(file).catch(() => null)
    if (stats?.isFile() !== true) continue
    const [real, realFolder, realHome] = await Promise.all(
      [file, folder, home].map((location) => fs.realpath(location).catch(() => location)),
    )
    // A link in the folder that leads out of it is still an entry of it.
    const entry = entryIn(realFolder!, real!) ?? entryIn(folder, file)
    if (entry !== null) return { path: entry, folder: parentPath(entry).replace(/\/$/, '') }
    return {
      path: real!.split(nodePath.sep).join('/'),
      folder: displayPath(nodePath.dirname(real!), realHome!),
    }
  }
  return null
}
