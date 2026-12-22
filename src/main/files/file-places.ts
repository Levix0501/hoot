import nodePath from 'node:path'
import { isEntryPath, isMarkdownPath, type PanelFolder } from '../../shared/files'

/** A folder a file may be in, and where it is on disk: its root, or that root's real path. */
export interface FolderAt {
  folder: PanelFolder
  root: string
}

/** A file's folder among the projects' folders and worktrees, and its path from there. */
export interface FilePlace {
  folder: PanelFolder
  /** The file's path from the folder (see `src/shared/files.ts`). */
  entry: string
}

/**
 * The path of `file` (a full path) from the folder at `root`, as the file
 * panel names an entry of it; `null` when it is not in the folder, and for
 * the folder itself.
 */
export function entryIn(
  root: string,
  file: string,
  path: typeof nodePath = nodePath,
): string | null {
  const relative = path.relative(root, file)
  if (
    relative === '' ||
    relative === '..' ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  ) {
    return null
  }
  const entry = relative.split(path.sep).join('/')
  return isEntryPath(entry) ? entry : null
}

/**
 * The folder `file` (a full path) is in among `folders`, the projects' own
 * folders and their worktrees, and its path from there: the innermost
 * folder, when one holds another, as a worktree made inside its project's
 * folder. `null` when none holds it, and for a folder's root itself.
 */
export function placeOfFile(
  file: string,
  folders: readonly FolderAt[],
  path: typeof nodePath = nodePath,
): FilePlace | null {
  let found: (FilePlace & { depth: number }) | null = null
  for (const { folder, root } of folders) {
    const entry = entryIn(root, file, path)
    if (entry === null) continue
    const depth = path.resolve(root).length
    if (found === null || depth > found.depth) found = { folder, entry, depth }
  }
  return found === null ? null : { folder: found.folder, entry: found.entry }
}

/**
 * The Markdown files among the arguments Hoot was started with, as Windows
 * passes a file it is asked to open Hoot with: arguments that are no
 * switches and are named as Markdown files, full paths or paths from
 * `directory`, the folder Hoot was started in.
 */
export function markdownArguments(
  argv: readonly string[],
  directory: string,
  path: typeof nodePath = nodePath,
): string[] {
  return argv
    .filter((argument) => !argument.startsWith('-') && isMarkdownPath(argument))
    .map((argument) => path.resolve(directory, argument))
}

/**
 * The full path a file named in a terminal has: `text` as it shows there,
 * from `home` when it starts with `~/` (`~\` on Windows too), from
 * `directory`, the folder the session runs in, when it is relative. `null`
 * for one named by `~` alone or by another user's `~name`.
 */
export function namedFilePath(
  text: string,
  directory: string,
  home: string,
  path: typeof nodePath = nodePath,
): string | null {
  if (text.startsWith('~')) {
    const rest = text.slice(1)
    if (rest === '' || !(rest.startsWith('/') || rest.startsWith(path.sep))) return null
    return path.join(home, rest)
  }
  return path.resolve(directory, text)
}
