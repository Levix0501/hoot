import fs from 'node:fs/promises'
import nodePath from 'node:path'
import { folderKey, isMarkdownPath, type PanelFolder } from '../../shared/files'
import type { FileOpenRequest } from '../../shared/ipc'
import { placeOfFile, type FilePlace } from './file-places'

export interface FileOpenerOptions {
  /** The projects' own folders and their worktrees, those that are there. */
  folders(): Promise<PanelFolder[]> | PanelFolder[]
  /** Opens a file in a tab of the window. */
  openInWindow(request: FileOpenRequest): void
  path?: typeof nodePath
  stat?(file: string): Promise<{ isFile(): boolean }>
  realpath?(file: string): Promise<string>
}

/**
 * Opens Markdown files Hoot is asked to open by their full paths, each in a
 * tab of the window: one in a project's own folder or in one of its worktrees
 * among that folder's sessions, as a click in its tree opens it, and any
 * other beside what the window shows. Nothing opens for a path that names no
 * Markdown file. A file that a session named opens beside that session
 * instead (see `openNamed`).
 */
export class FileOpener {
  private readonly path: typeof nodePath

  constructor(private readonly options: FileOpenerOptions) {
    this.path = options.path ?? nodePath
  }

  async open(file: string): Promise<void> {
    if (!(await this.isMarkdownFile(file))) return
    const place = await this.placeOf(file)
    this.options.openInWindow(place ?? { folder: null, entry: await this.outsidePath(file) })
  }

  /**
   * The path the window opens a Markdown file by that a session named, by its
   * full path, in a tab beside that session, whose tab is among those of
   * `folder`, or in the chats' row, which is the row of no folder (`null`):
   * its path from the folder, or its full path when it is outside (see
   * `isOutsidePath`). `null` for a path that names no Markdown file.
   */
  async openNamed(file: string, folder: PanelFolder | null): Promise<string | null> {
    if (!(await this.isMarkdownFile(file))) return null
    // In the session's folder, also when that holds another project or a worktree with the file.
    const own = folder === null ? null : await this.placeOf(file, [folder])
    return own?.entry ?? (await this.outsidePath(file))
  }

  /** Whether `file` is the full path of a Markdown file that is there. */
  private async isMarkdownFile(file: string): Promise<boolean> {
    if (!this.path.isAbsolute(file) || !isMarkdownPath(this.path.basename(file))) return false
    const stats = await (this.options.stat ?? fs.stat)(file).catch(() => null)
    return stats?.isFile() === true
  }

  /**
   * How the window names a file outside the folder it opens it in: by its
   * real path, so that a file has one tab there, whatever path led to it.
   */
  private async outsidePath(file: string): Promise<string> {
    const real = await (this.options.realpath ?? fs.realpath)(file).catch(() => file)
    return real.split(this.path.sep).join('/')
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
 * The files the window is to open in tabs, which wait while it cannot take
 * them: before its page has started, or while it loads again.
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
