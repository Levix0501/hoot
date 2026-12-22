import nodePath from 'node:path'
import type { BrowserWindow, WebContents } from 'electron'
import { IMAGE_EXTENSIONS } from './folder-files'
import { FileWatcher } from './file-watcher'
import { entryExtension, type PanelFolder } from '../../shared/files'
import { IpcChannel } from '../../shared/ipc'

/**
 * A window that shows one Markdown file, a document: one outside every
 * project's folder and worktree, or one that a chat named (see
 * `FileOpener.openNamed`). The window reads only the file and the pictures
 * it shows of a folder the file is in, and writes only the file and the
 * pictures pasted or dropped into it, next to it.
 */
export interface DocumentWindow {
  window: BrowserWindow
  /** The folder the file is in (see `DocumentWindows.show`), as the window's file panel names it. */
  folder: PanelFolder
  /** The file's path from the folder. */
  entry: string
  /** Follows the file, whose changes the window takes in. */
  watcher: FileWatcher
}

interface Open extends DocumentWindow {
  /** The file as the windows are told apart by (see `DocumentWindowsOptions.fileKey`). */
  key: string
  /** Whether the window may close now: its edits were saved or given up. */
  closing: boolean
}

export interface DocumentWindowsOptions {
  /**
   * Makes the window of the document at `file`, a full path, which shows
   * once its page is ready; `near` is the window it opens from, if any.
   */
  createWindow(file: string, near: BrowserWindow | null): BrowserWindow
  /**
   * What tells two paths of the same file apart from two files: the file's
   * real path, in lowercase where file names are compared without case.
   */
  fileKey(file: string): string
  /** Brings a window forward, as when its file is opened again. */
  present(window: BrowserWindow): void
  path?: typeof nodePath
}

/**
 * The document windows open, one for each file. A window closes once its
 * edits are saved: asked to close, it asks its page to save them first,
 * which then closes it (see `close`), unless Hoot is quitting, when the page
 * saves what it holds as it goes.
 */
export class DocumentWindows {
  private readonly open = new Map<number, Open>()
  private quitting = false
  private readonly path: typeof nodePath

  constructor(private readonly options: DocumentWindowsOptions) {
    this.path = options.path ?? nodePath
  }

  /**
   * Shows the window of the document at `file`, a full path: the one open
   * for it, or a new one, which shows pictures of `folder`, the project's
   * folder or the worktree the file is in, or of the folder right around the
   * file (`null`).
   */
  show(file: string, folder: string | null = null): void {
    const key = this.options.fileKey(file)
    for (const document of this.open.values()) {
      if (document.key !== key || document.window.isDestroyed()) continue
      this.options.present(document.window)
      return
    }
    const near = [...this.open.values()].at(-1)?.window ?? null
    const window = this.options.createWindow(file, near?.isDestroyed() === false ? near : null)
    const id = window.webContents.id
    const root = folder ?? this.path.dirname(file)
    const document: Open = {
      window,
      folder: { projectRoot: root, worktreePath: null },
      entry: this.path.relative(root, file).split(this.path.sep).join('/'),
      watcher: new FileWatcher(),
      key,
      closing: false,
    }
    this.open.set(id, document)
    document.watcher.on('changed', (watched, entry) => {
      if (!window.isDestroyed()) window.webContents.send(IpcChannel.filesChanged, watched, entry)
    })
    window.on('close', (event) => {
      // A page that is gone, or not there yet, has nothing to save.
      if (document.closing || this.quitting || !this.answers(window)) return
      event.preventDefault()
      window.webContents.send(IpcChannel.documentCloseRequested)
    })
    window.on('closed', () => {
      document.watcher.dispose()
      if (this.open.get(id) === document) this.open.delete(id)
    })
  }

  /** The document a page of a document window is of, if it is one. */
  of(contents: WebContents): DocumentWindow | undefined {
    return this.open.get(contents.id)
  }

  /** Whether any document window is open. */
  get any(): boolean {
    return this.open.size > 0
  }

  /** Asks the window of the page `contents` to close, as its close button does. */
  requestClose(contents: WebContents): void {
    this.open.get(contents.id)?.window.close()
  }

  /** Closes the window of the page `contents`, whose edits were saved or given up. */
  close(contents: WebContents): void {
    const document = this.open.get(contents.id)
    if (document === undefined) return
    document.closing = true
    document.window.close()
  }

  /**
   * Hoot quits, or no longer does: while it does, windows close without
   * waiting, their pages writing their edits as they unload.
   */
  setQuitting(quitting: boolean): void {
    this.quitting = quitting
  }

  /** Every document window, as their colors change with the appearance. */
  windows(): BrowserWindow[] {
    return [...this.open.values()]
      .map((document) => document.window)
      .filter((window) => !window.isDestroyed())
  }

  /** Stops following the files, as Hoot quits. */
  dispose(): void {
    for (const document of this.open.values()) document.watcher.dispose()
  }

  private answers(window: BrowserWindow): boolean {
    const contents = window.webContents
    return !contents.isDestroyed() && !contents.isCrashed() && !contents.isLoading()
  }
}

/**
 * Whether a document window may read `entry` of its folder: its own file,
 * and the pictures that file shows, which are read to be drawn.
 */
export function documentReads(document: DocumentWindow, entry: string): boolean {
  if (entry === document.entry) return true
  const extension = entryExtension(entry)
  return extension !== null && (extension === 'svg' || IMAGE_EXTENSIONS.has(extension))
}

/** Whether the folder a page names is its document window's own. */
export function isDocumentFolder(
  document: DocumentWindow,
  root: string,
  worktreePath: string | null,
): boolean {
  return worktreePath === null && root === document.folder.projectRoot
}
