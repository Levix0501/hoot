import nodePath from 'node:path'
import {
  entryExtension,
  isMarkdownPath,
  isOutsidePath,
  parentPath,
  type AddFileResult,
  type FileVersion,
  type ReadFileResult,
  type WriteFileResult,
} from '../../shared/files'
import { messages } from '../../shared/i18n/messages'
import { entryIn } from './file-places'
import {
  addFileNextTo,
  entryLocation,
  IMAGE_EXTENSIONS,
  readFile,
  writeTextFile,
} from './folder-files'

const notOpen = () => ({ kind: 'error', message: messages().files.notOpened }) as const

/** Where a file is: the folder it is in, and its path from there. */
interface Place {
  folder: string
  entry: string
}

/**
 * The files outside a folder that the user opened in tabs among the folder's
 * sessions, by their full paths (see `isOutsidePath`): the window reads and
 * writes no other file outside the folders it shows, but the pictures of a
 * Markdown file among them, which it reads from a folder that file is in
 * (see `open`) and puts next to it.
 */
export class OutsideFiles {
  /** Each file, with the folder it refers to others from (see `ReadFileResult`). */
  private readonly opened = new Map<string, string>()

  /**
   * Lets the window open a file the user named by its path. A Markdown file
   * refers to files of `folder`, the project's folder or the worktree it is
   * in, as in a tab of that folder, or of the folder right around it
   * (`null`).
   */
  open(file: string, folder: string | null = null): void {
    const entry = folder === null ? null : entryIn(folder, nodePath.normalize(file))
    this.opened.set(file, entry === null ? parentPath(file) : file.slice(0, -entry.length))
  }

  /** Where a file the user opened is on disk; `null` for any other. */
  location(file: string): string | null {
    return this.opened.has(file) ? nodePath.normalize(file) : null
  }

  /** Where what the file panel follows is on disk: an entry of `folder`, or a file outside it. */
  locate(folder: string, entry: string): string | null {
    return isOutsidePath(entry) ? this.location(entry) : entryLocation(folder, entry)
  }

  private placeOf(file: string): Place | null {
    const location = this.location(file)
    if (location === null) return null
    return { folder: nodePath.dirname(location), entry: nodePath.basename(location) }
  }

  /** Where a picture is that a Markdown file the user opened may show (see `open`). */
  private pictureOf(file: string): Place | null {
    const extension = entryExtension(file)
    if (extension === null || (extension !== 'svg' && !IMAGE_EXTENSIONS.has(extension))) return null
    for (const [document, top] of this.opened) {
      if (!isMarkdownPath(document)) continue
      const folder = nodePath.normalize(top)
      const entry = entryIn(folder, nodePath.normalize(file))
      if (entry !== null) return { folder, entry }
    }
    return null
  }

  async readFile(file: string): Promise<ReadFileResult> {
    const place = this.placeOf(file) ?? this.pictureOf(file)
    if (place === null) return notOpen()
    const result = await readFile(place.folder, place.entry)
    const top = this.opened.get(file)
    return result.kind === 'text' && top !== undefined ? { ...result, top } : result
  }

  async writeFile(
    file: string,
    content: string,
    expected: FileVersion,
    bom: boolean,
  ): Promise<WriteFileResult> {
    const place = this.placeOf(file)
    return place === null
      ? notOpen()
      : writeTextFile(place.folder, place.entry, content, expected, bom)
  }

  /** Puts a picture next to the document `document` (see `addFileNextTo`), and gives its full path. */
  async addFile(
    document: string,
    name: string,
    bytes: Uint8Array,
    source: string,
  ): Promise<AddFileResult> {
    const place = this.placeOf(document)
    if (place === null) return notOpen()
    const added = await addFileNextTo(place.folder, place.entry, name, bytes, source)
    return added.kind === 'added'
      ? { kind: 'added', file: `${parentPath(document)}${added.file}` }
      : added
  }
}
