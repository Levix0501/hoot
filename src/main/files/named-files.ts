import fs from 'node:fs/promises'
import nodePath from 'node:path'
import type { FilePreview } from '../../shared/files'
import { namedFilePath } from './file-places'
import { readFile } from './folder-files'

/** How many lines of a file a preview has, and how long they are at most in all. */
const PREVIEW = { lines: 400, length: 40_000 }

/**
 * The full path of the file that `name` names in a session that runs in
 * `folder` (see `namedFilePath`); `null` when no file is there.
 */
export async function findNamedFile(
  name: string,
  folder: string,
  home: string,
): Promise<string | null> {
  if (name.includes('\0')) return null
  const file = namedFilePath(name, folder, home)
  if (file === null) return null
  const stats = await fs.stat(file).catch(() => null)
  return stats?.isFile() === true ? file : null
}

/**
 * What a preview shows of the text file at `file`, a full path: its first
 * lines, or those around the line numbered `line`. `null` for a file that is
 * not there, or is no text.
 */
export async function previewFile(file: string, line: number | null): Promise<FilePreview | null> {
  const read = await readFile(nodePath.dirname(file), nodePath.basename(file))
  if (read.kind !== 'text') return null
  const lines = read.content.replace(/\r?\n$/, '').split(/\r?\n/)
  // One past the end shows the end.
  const at = Math.min(line ?? 1, lines.length)
  const start = Math.max(0, at - 1 - PREVIEW.lines / 2)
  const shown = lines.slice(start, start + PREVIEW.lines)
  let length = 0
  const end = shown.findIndex((text) => (length += text.length + 1) > PREVIEW.length)
  // What is left of a line that is too long by itself is better than nothing.
  const text = shown.slice(0, end === -1 ? undefined : Math.max(1, end)).join('\n')
  return { text: text.slice(0, PREVIEW.length), from: start + 1 }
}
