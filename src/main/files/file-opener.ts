import fs from 'node:fs/promises'
import nodePath from 'node:path'
import { folderKey, isMarkdownPath, type PanelFolder } from '../../shared/files'
import type { FileOpenRequest } from '../../shared/ipc'
import { placeOfFile, type FilePlace } from './file-places'

export interface FileOpenerOptions {
  /** The projects' own folders and their worktrees, those that are there. */
  folders(): Promise<PanelFolder[]> | PanelFolder[]
  /** Opens a file of one of them in a tab among that folder's sessions. */
  openInWindow(request: FileOpenRequest): void
  /**
   * Opens a Markdown file in a document window, which shows the pictures of
   * `folder`, the project's folder or the worktree the file is in, or of the
   * folder right around it (`null`).
   */
  openDocument(file: string, folder: string | null): void
  /** Shows a file in Finder (File Explorer on Windows). */
  reveal(file: string): void
  path?: typeof nodePath
  stat?(file: string): Promise<{ isFile(): boolean }>
  realpath?(file: string): Promise<string>
}

/**
 * What a request may open: only Markdown files, as dropped on the window, or
 * any file, as a link of a document leads to.
 */
export type OpenScope = 'markdown' | 'any'

/**
 * Opens files Hoot is asked to open by their full paths: one in a project's
 * own folder or in one of its worktrees in a tab among that folder's
 * sessions, as a click in its tree opens it; a Markdown file elsewhere in a
 * document window; any other file elsewhere, which only a link of a document
 * can lead to, in Finder. Nothing opens for a path that names no file. A
 * file that a session named opens beside that session instead (see
 * `openNamed`), and one that a project's document leads to as that document
 * did (see `openLinked`).
 */
export class FileOpener {
  private readonly path: typeof nodePath

  constructor(private readonly options: FileOpenerOptions) {
    this.path = options.path ?? nodePath
  }

  async open(file: string, scope: OpenScope): Promise<void> {
    const markdown = isMarkdownPath(this.path.basename(file))
    if (scope === 'markdown' && !markdown) return
    if (!(await this.isFile(file))) return
    const place = await this.placeOf(file)
    if (place !== null) this.options.openInWindow(place)
    else if (markdown) this.options.openDocument(file, null)
    else this.options.reveal(file)
  }

  /**
   * Opens a Markdown file that a session named, by its full path, beside
   * that session, whose tab is among those of `folder`: gives the path the
   * window opens it by in a tab there. That is its path from the folder, or
   * its full path when it is in another project's folder or worktree (see
   * `isOutsidePath`). A file in no project opens in a document window, and
   * so does any that a chat in the chats' row named, which is the row of no
   * folder (`null`): `null` then, and for a path that names no Markdown
   * file.
   */
  async openNamed(file: string, folder: PanelFolder | null): Promise<string | null> {
    if (!isMarkdownPath(this.path.basename(file)) || !(await this.isFile(file))) return null
    // In the session's folder, also when that holds another project or a worktree with the file.
    const own = folder === null ? null : await this.placeOf(file, [folder])
    if (own !== null) return own.entry
    if ((await this.placeOf(file)) === null) {
      this.options.openDocument(file, null)
      return null
    }
    const real = await (this.options.realpath ?? fs.realpath)(file).catch(() => file)
    if (folder !== null) return real.split(this.path.sep).join('/')
    this.options.openDocument(real, await this.folderOf(real))
    return null
  }

  /**
   * Opens a file that a link in a document window leads to, `document` being
   * the document there, both by their full paths: as `open` opens any file,
   * but a Markdown file in a document window too when the document is in a
   * project, as one that a chat named is (see `openNamed`).
   */
  async openLinked(file: string, document: string): Promise<void> {
    const markdown = isMarkdownPath(this.path.basename(file))
    if (markdown && (await this.placeOf(document)) !== null) await this.openNamed(file, null)
    else await this.open(file, 'any')
  }

  /** Whether `file` is the full path of a file that is there. */
  private async isFile(file: string): Promise<boolean> {
    if (!this.path.isAbsolute(file)) return false
    const stats = await (this.options.stat ?? fs.stat)(file).catch(() => null)
    return stats?.isFile() === true
  }

  /**
   * The folder a file (a full path) is in among the projects' folders and
   * worktrees, or among `folders`, and its path from there: by the path as
   * it is given, or else by its real path, as a path through a symbolic link
   * is.
   */
  async placeOf(file: string, folders?: readonly PanelFolder[]): Promise<FilePlace | null> {
    const searched = folders ?? (await this.options.folders())
    const given = placeOfFile(
      file,
      searched.map((folder) => ({ folder, root: folderKey(folder) })),
      this.path,
    )
    if (given !== null) return given
    const realpath = this.options.realpath ?? fs.realpath
    const real = await realpath(file).catch(() => file)
    const roots = await Promise.all(
      searched.map(async (folder) => ({
        folder,
        root: await realpath(folderKey(folder)).catch(() => folderKey(folder)),
      })),
    )
    return placeOfFile(real, roots, this.path)
  }

  /**
   * Where the project's folder or the worktree a file is in is on disk,
   * `file` being the file's real path; `null` when it is in none.
   */
  async folderOf(file: string): Promise<string | null> {
    const place = await this.placeOf(file)
    return place === null ? null : this.path.resolve(file.slice(0, -place.entry.length))
  }
}

/**
 * The files the window is to open in tabs of their folders, which wait
 * while it cannot take them: before its page has started, or while it loads
 * again.
 */
export class FileOpenRequests {
  private waiting: FileOpenRequest[] = []
  private ready = false

  /** `send` gives a request to the window's page, or says it could not. */
  constructor(private readonly send: (request: FileOpenRequest) => boolean) {}

  /** Opens a file in the window, now or once the window can. */
  request(request: FileOpenRequest): void {
    if (this.ready && this.send(request)) return
    this.waiting.push(request)
  }

  /** The window's page can open files now: these are the ones asked for before. */
  take(): FileOpenRequest[] {
    this.ready = true
    const taken = this.waiting
    this.waiting = []
    return taken
  }

  /** The window's page loads again, or the window closed: requests wait for the next page. */
  reset(): void {
    this.ready = false
  }
}
