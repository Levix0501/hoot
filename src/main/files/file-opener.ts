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
  /** Opens a Markdown file outside them in a document window. */
  openDocument(file: string): void
  /** Shows a file in Finder (File Explorer on Windows). */
  reveal(file: string): void
  path?: typeof nodePath
  stat?(file: string): Promise<{ isFile(): boolean }>
  realpath?(file: string): Promise<string>
}

/**
 * What a request may open: only Markdown files, as dropped on the window or
 * named in a terminal, or any file, as a link of a document leads to.
 */
export type OpenScope = 'markdown' | 'any'

/**
 * Opens files Hoot is asked to open by their full paths: one in a project's
 * own folder or in one of its worktrees in a tab among that folder's
 * sessions, as a click in its tree opens it; a Markdown file elsewhere in a
 * document window; any other file elsewhere, which only a link of a document
 * can lead to, in Finder. Nothing opens for a path that names no file.
 */
export class FileOpener {
  private readonly path: typeof nodePath

  constructor(private readonly options: FileOpenerOptions) {
    this.path = options.path ?? nodePath
  }

  async open(file: string, scope: OpenScope): Promise<void> {
    if (!this.path.isAbsolute(file)) return
    const markdown = isMarkdownPath(this.path.basename(file))
    if (scope === 'markdown' && !markdown) return
    const stats = await (this.options.stat ?? fs.stat)(file).catch(() => null)
    if (stats === null || !stats.isFile()) return
    const place = await this.placeOf(file)
    if (place !== null) this.options.openInWindow(place)
    else if (markdown) this.options.openDocument(file)
    else this.options.reveal(file)
  }

  /**
   * The folder a file (a full path) is in among the projects' folders and
   * worktrees, and its path from there: by the path as it is given, or else
   * by its real path, as a path through a symbolic link is.
   */
  async placeOf(file: string): Promise<FilePlace | null> {
    const folders = await this.options.folders()
    const given = placeOfFile(
      file,
      folders.map((folder) => ({ folder, root: folderKey(folder) })),
      this.path,
    )
    if (given !== null) return given
    const realpath = this.options.realpath ?? fs.realpath
    const real = await realpath(file).catch(() => file)
    const roots = await Promise.all(
      folders.map(async (folder) => ({
        folder,
        root: await realpath(folderKey(folder)).catch(() => folderKey(folder)),
      })),
    )
    return placeOfFile(real, roots, this.path)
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
