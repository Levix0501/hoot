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
import { entryIn } from './file-places'
import {
  addFileNextTo,
  entryLocation,
  IMAGE_EXTENSIONS,
  readFile,
  writeTextFile,
} from './folder-files'

const NOT_OPEN = { kind: 'error', message: 'This file was not opened in Hoot.' } as const

/** Where a file is: the folder it is in, and its path from there. */
interface Place {
  folder: string
  entry: string
}

/**
 * The files outside a folder that the user opened in tabs among the folder's
 * sessions, by their full paths (see `isOutsidePath`): the window reads and
 * writes no other file outside the folders it shows, but the pictures of a
 * Markdown file among them, which it reads from that file's folder and puts
 * next to it, as a document window does.
 */
export class OutsideFiles {
  private readonly opened = new Set<string>()

  /** Lets the window open a file the user named by its path. */
  open(file: string): void {
    this.opened.add(file)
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

  /** Where a picture is that a Markdown file the user opened may show: in that file's folder. */
  private pictureOf(file: string): Place | null {
    const extension = entryExtension(file)
    if (extension === null || (extension !== 'svg' && !IMAGE_EXTENSIONS.has(extension))) return null
    for (const document of this.opened) {
      if (!isMarkdownPath(document)) continue
      const folder = nodePath.dirname(nodePath.normalize(document))
      const entry = entryIn(folder, nodePath.normalize(file))
      if (entry !== null) return { folder, entry }
    }
    return null
  }

  async readFile(file: string): Promise<ReadFileResult> {
    const place = this.placeOf(file) ?? this.pictureOf(file)
    return place === null ? NOT_OPEN : readFile(place.folder, place.entry)
  }

  async writeFile(
    file: string,
    content: string,
    expected: FileVersion,
    bom: boolean,
  ): Promise<WriteFileResult> {
    const place = this.placeOf(file)
    return place === null
      ? NOT_OPEN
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
    if (place === null) return NOT_OPEN
    const added = await addFileNextTo(place.folder, place.entry, name, bytes, source)
    return added.kind === 'added'
      ? { kind: 'added', file: `${parentPath(document)}${added.file}` }
      : added
  }
}
