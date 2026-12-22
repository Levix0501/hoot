import { EventEmitter } from 'node:events'
import nodePath from 'node:path'
import type { BrowserWindow } from 'electron'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { IpcChannel } from '../../shared/ipc'
import { DocumentWindows, documentReads, isDocumentFolder } from './document-windows'

let nextId = 1

/** A window as the document windows use one, whose page answers unless `loading` or crashed. */
class FakeWindow extends EventEmitter {
  destroyed = false
  readonly webContents = {
    id: nextId++,
    send: vi.fn<(channel: string, ...args: unknown[]) => void>(),
    isDestroyed: () => this.destroyed,
    isCrashed: () => false,
    isLoading: () => this.loading,
  }
  constructor(public loading = false) {
    super()
  }
  isDestroyed() {
    return this.destroyed
  }
  /** Closes as Electron does: unless `close` was prevented, the window goes. */
  close() {
    let prevented = false
    this.emit('close', { preventDefault: () => (prevented = true) })
    if (prevented) return
    this.destroyed = true
    this.emit('closed')
  }
}

describe('DocumentWindows', () => {
  let documents: DocumentWindows
  let created: FakeWindow[]
  let presented: FakeWindow[]

  const open = (loading = false) => {
    created = []
    presented = []
    documents = new DocumentWindows({
      createWindow: () => {
        const window = new FakeWindow(loading)
        created.push(window)
        return window as unknown as BrowserWindow
      },
      fileKey: (file) => file.toLowerCase(),
      present: (window) => presented.push(window as unknown as FakeWindow),
      path: nodePath.posix,
    })
  }

  afterEach(() => documents.dispose())

  it('opens one window for each file, and brings it forward when opened again', () => {
    open()
    documents.show('/notes/Todo.md')
    documents.show('/notes/todo.md')
    documents.show('/notes/plan.md')
    expect(created).toHaveLength(2)
    expect(presented).toEqual([created[0]])
    const contents = created[0]!.webContents as unknown as Electron.WebContents
    expect(documents.of(contents)).toMatchObject({
      folder: { projectRoot: '/notes', worktreePath: null },
      entry: 'Todo.md',
    })
  })

  it('shows a file from the folder it is given with it', () => {
    open()
    documents.show('/work/app/docs/plan.md', '/work/app')
    const contents = created[0]!.webContents as unknown as Electron.WebContents
    expect(documents.of(contents)).toMatchObject({
      folder: { projectRoot: '/work/app', worktreePath: null },
      entry: 'docs/plan.md',
    })
  })

  it('asks the page to save before the window closes, and closes once it is told to', () => {
    open()
    documents.show('/notes/todo.md')
    const [window] = created
    const contents = window!.webContents as unknown as Electron.WebContents
    documents.requestClose(contents)
    expect(window!.destroyed).toBe(false)
    expect(window!.webContents.send).toHaveBeenCalledWith(IpcChannel.documentCloseRequested)
    documents.close(contents)
    expect(window!.destroyed).toBe(true)
    expect(documents.of(contents)).toBeUndefined()
    expect(documents.any).toBe(false)
  })

  it('closes at once while Hoot quits, and while its page is not there to answer', () => {
    open()
    documents.show('/notes/todo.md')
    documents.setQuitting(true)
    created[0]!.close()
    expect(created[0]!.destroyed).toBe(true)

    open(true)
    documents.show('/notes/plan.md')
    created[0]!.close()
    expect(created[0]!.destroyed).toBe(true)
  })
})

describe('what a document window may read', () => {
  const document = {
    folder: { projectRoot: '/notes', worktreePath: null },
    entry: 'todo.md',
  } as Parameters<typeof documentReads>[0]

  it('reads its file and pictures, nothing else', () => {
    expect(documentReads(document, 'todo.md')).toBe(true)
    expect(documentReads(document, 'images/a.PNG')).toBe(true)
    expect(documentReads(document, 'diagram.svg')).toBe(true)
    expect(documentReads(document, 'plan.md')).toBe(false)
    expect(documentReads(document, '.env')).toBe(false)
  })

  it('only in its own folder', () => {
    expect(isDocumentFolder(document, '/notes', null)).toBe(true)
    expect(isDocumentFolder(document, '/other', null)).toBe(false)
    expect(isDocumentFolder(document, '/notes', '/notes')).toBe(false)
  })
})
