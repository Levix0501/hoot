import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  AddressChanges,
  CreateEntryResult,
  EntryMove,
  MoveEntriesResult,
  PanelFolder,
  ReadFileResult,
  RenameEntryResult,
  TrashEntriesResult,
  WriteFileResult,
} from '../../shared/files'
import { setLanguage } from '../../shared/i18n/set-language'
import type { ToastOptions } from '../lib/toast'
import {
  folderTree,
  formattedView,
  setFileOpener,
  useFilesStore,
  type FileTab,
  type OpenText,
} from './files-store'

const { api, toast } = vi.hoisted(() => {
  vi.stubGlobal('window', new EventTarget())
  return {
    api: {
      createEntry: vi.fn<(folder: PanelFolder, entry: string) => Promise<CreateEntryResult>>(),
      renameEntry:
        vi.fn<(folder: PanelFolder, from: string, to: string) => Promise<RenameEntryResult>>(),
      moveEntries:
        vi.fn<
          (
            folder: PanelFolder,
            moves: readonly EntryMove[],
            earlier: readonly AddressChanges[],
          ) => Promise<MoveEntriesResult>
        >(),
      trashEntries:
        vi.fn<(folder: PanelFolder, entries: string[]) => Promise<TrashEntriesResult>>(),
      readFile: vi.fn<(folder: PanelFolder, path: string) => Promise<ReadFileResult>>(),
      writeFile:
        vi.fn<(folder: PanelFolder, path: string, content: string) => Promise<WriteFileResult>>(),
      watchFiles: vi.fn<() => void>(),
      onFilesChanged: vi.fn<() => void>(),
    },
    toast: {
      error: vi.fn<(title: string, options?: ToastOptions) => string>(),
      warning: vi.fn<(title: string, options?: ToastOptions) => string>(),
      info: vi.fn<(title: string, options?: ToastOptions) => string>(),
      dismiss: vi.fn<(id: string) => void>(),
    },
  }
})
vi.mock('../lib/api', () => ({ api }))
vi.mock('../lib/toast', () => ({ toast }))
vi.mock('../files/folder-tree', () => ({
  FolderTree: class {
    isNamingNewEntry = false
    expandedFolders = () => ['']
    refresh = () => {}
    refreshExpanded = () => {}
    follow = async () => {}
    moveEntries = (moves: EntryMove[], work: (moves: EntryMove[]) => Promise<EntryMove[]>) =>
      work(moves)
  },
}))
vi.mock('./remote-store', () => ({ useRemoteStore: {} }))

const folder: PanelFolder = { projectRoot: '/work/notes', worktreePath: null }

/** The folder's files, which creating one adds to. */
let files: Set<string>
const create = () => useFilesStore.getState().createMarkdown(folder)

const version = { mtimeMs: 1, size: 4 }
/** A file's text, saved and as the editor holds it. */
const text = (base: string, local = base): OpenText => ({
  base,
  local,
  version,
  bom: false,
  generation: 0,
  saving: false,
  saveError: null,
  conflict: null,
  deleted: false,
})

/** Opens tabs of the folder's files, whether or not the files are still there, whose editors hold `local`. */
const openTabs = (paths: string[], local = 'text') =>
  useFilesStore.setState({
    folders: {
      [folder.projectRoot]: {
        folder,
        tabs: paths.map((path, id) => ({
          id,
          path,
          view: formattedView(path),
          content: { kind: 'text', text: text('text', local) },
        })),
      },
    },
  })
const tabs = (): FileTab[] => useFilesStore.getState().folders[folder.projectRoot]!.tabs

beforeEach(() => {
  files = new Set()
  openTabs([])
  toast.error.mockReset()
  api.createEntry.mockReset().mockImplementation(async (_folder, entry) => {
    if (files.has(entry)) return { kind: 'exists' }
    files.add(entry)
    return { kind: 'created' }
  })
})

afterEach(() => setLanguage('en'))

describe('a new Markdown file', () => {
  it('is untitled, and numbered while others are', async () => {
    expect(await create()).toBe('Untitled.md')
    expect(await create()).toBe('Untitled-1.md')
    files.add('Untitled-2.md')
    expect(await create()).toBe('Untitled-3.md')
    // A name that is free again is taken again.
    files.delete('Untitled-1.md')
    expect(await create()).toBe('Untitled-1.md')
    expect(api.createEntry).toHaveBeenLastCalledWith(folder, 'Untitled-1.md')
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('leaves its name to a tab still open, whose file is gone', async () => {
    openTabs(['Untitled.md', 'notes.md'])
    expect(await create()).toBe('Untitled-1.md')
    expect([...files]).toEqual(['Untitled-1.md'])
  })

  it('is untitled in the language of the interface', async () => {
    await setLanguage('zh-CN')
    expect(await create()).toBe('未命名.md')
  })

  it('is none when it cannot be created, which a toast says, with why', async () => {
    api.createEntry.mockResolvedValueOnce({ kind: 'error', message: 'read-only file system' })
    expect(await create()).toBeNull()
    api.createEntry.mockRejectedValueOnce(new Error('not connected'))
    expect(await create()).toBeNull()
    expect(api.createEntry).toHaveBeenCalledTimes(2)
    expect(toast.error.mock.calls).toEqual([
      ['Could not create the file.', { description: 'read-only file system' }],
      ['Could not create the file.', { description: 'not connected' }],
    ])
  })

  it('is none once every name is taken', async () => {
    api.createEntry.mockResolvedValue({ kind: 'exists' })
    expect(await create()).toBeNull()
    expect(toast.error).toHaveBeenCalledExactlyOnceWith('Could not create the file.', {
      description: 'The folder already has files named like "Untitled.md".',
    })
  })
})

const start = (path: string) => useFilesStore.getState().startRenaming(folder, path)
const finish = (name: string | null) => useFilesStore.getState().finishRenaming(name)
/** Whether the dialog still asks for a name. */
const asks = () => useFilesStore.getState().renaming !== null
const paths = () => tabs().map((tab) => tab.path)

/** What the tab of the file `from` shows once it is named `name`, and in which of its editors. */
const shownAs = async (from: string, name: string) => {
  openTabs([from])
  start(from)
  await finish(name)
  const [tab] = tabs()
  return [tab?.view, tab?.content.kind === 'text' ? tab.content.text.generation : null]
}

describe('a file named in the tree', () => {
  afterEach(() => setFileOpener((opened, path) => useFilesStore.getState().openFile(opened, path)))

  it('opens in the pane of the tree, with the keyboard in it unless the next one is being named by then', async () => {
    const opened = vi.fn<Parameters<typeof setFileOpener>[0]>()
    setFileOpener(opened)
    const { createEntry } = useFilesStore.getState()
    expect(await createEntry(folder, 'a.md')).toBe(true)
    Object.assign(folderTree(folder), { isNamingNewEntry: true })
    expect(await createEntry(folder, 'b.md')).toBe(true)
    expect(await createEntry(folder, 'docs/')).toBe(true)
    expect(opened.mock.calls).toEqual([
      [folder, 'a.md', { focus: true, fromTree: true }],
      [folder, 'b.md', { focus: false, fromTree: true }],
    ])
  })
})

describe('renaming a file from its tab', () => {
  beforeEach(() => {
    useFilesStore.setState({ renaming: null })
    api.renameEntry.mockReset().mockResolvedValue({ kind: 'renamed' })
    api.readFile
      .mockReset()
      .mockResolvedValue({ kind: 'text', content: 'text', version, bom: false })
  })

  it('gives the file and its tab the name typed', async () => {
    openTabs(['Untitled.md', 'docs/a.ts'])
    start('Untitled.md')
    await finish('Meeting')
    expect(api.renameEntry).toHaveBeenCalledExactlyOnceWith(folder, 'Untitled.md', 'Meeting.md')
    expect(paths()).toEqual(['Meeting.md', 'docs/a.ts'])
    expect(asks()).toBe(false)
    start('docs/a.ts')
    await finish('b.ts')
    expect(paths()).toEqual(['Meeting.md', 'docs/b.ts'])
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('keeps the name when nothing else is typed', async () => {
    openTabs(['Untitled.md'])
    for (const name of [null, 'Untitled', 'Untitled.md', ' Untitled ']) {
      start('Untitled.md')
      await finish(name)
      expect(asks()).toBe(false)
    }
    expect(api.renameEntry).not.toHaveBeenCalled()
  })

  it('is not for a file outside the folder', () => {
    openTabs(['/home/me/notes.md'])
    start('/home/me/notes.md')
    expect(asks()).toBe(false)
  })

  it('asks for another name when the file cannot have the one typed', async () => {
    openTabs(['Untitled.md'])
    start('Untitled.md')
    await finish('a/b')
    expect(asks()).toBe(true)
    api.renameEntry.mockResolvedValueOnce({ kind: 'exists' })
    await finish('taken')
    expect(asks()).toBe(true)
    expect(paths()).toEqual(['Untitled.md'])
    expect(toast.error.mock.calls).toEqual([
      ['Could not rename "Untitled.md".', { description: '"a/b" is not a file name.' }],
      ['Could not rename "Untitled.md".', { description: '"taken.md" already exists.' }],
    ])
    await finish('free')
    expect(asks()).toBe(false)
    expect(paths()).toEqual(['free.md'])
  })

  it('leaves its name to a tab still open, whose file is gone', async () => {
    openTabs(['Untitled.md', 'gone.md'])
    start('Untitled.md')
    await finish('gone')
    expect(api.renameEntry).not.toHaveBeenCalled()
    expect(paths()).toEqual(['Untitled.md', 'gone.md'])
    expect(toast.error).toHaveBeenCalledExactlyOnceWith('Could not rename "Untitled.md".', {
      description: '"gone.md" already exists.',
    })
  })

  it('reads a file that was still being read by its new name', async () => {
    openTabs([])
    const reading = Promise.withResolvers<ReadFileResult>()
    api.readFile.mockReturnValueOnce(reading.promise)
    useFilesStore.getState().openFile(folder, 'slow.md')
    start('slow.md')
    await finish('slower')
    expect(tabs()).toMatchObject([{ path: 'slower.md', content: { kind: 'loading' } }])
    reading.resolve({ kind: 'missing' })
    await vi.waitFor(() => expect(tabs()[0]?.content.kind).toBe('text'))
    expect(api.readFile).toHaveBeenLastCalledWith(folder, 'slower.md')
  })

  it('goes on in the same editor, unless the new name calls for another', async () => {
    expect(await shownAs('a.md', 'b')).toEqual(['preview', 0])
    expect(await shownAs('a.md', 'b.markdown')).toEqual(['preview', 0])
    expect(await shownAs('a.svg', 'b.svg')).toEqual(['image', 0])
    expect(await shownAs('a.ts', 'b.ts')).toEqual([null, 0])
    // In another language, or shown in another way.
    expect(await shownAs('a.ts', 'a.css')).toEqual([null, 1])
    expect(await shownAs('a.txt', 'a.md')).toEqual(['preview', 1])
  })
})

const move = (...moves: [from: string, to: string][]) =>
  useFilesStore.getState().moveEntries(
    folder,
    moves.map(([from, to]) => ({ from, to })),
  )
const undo = () => useFilesStore.getState().undoMove(folder)
/** The moves made on disk so far. */
const made = () =>
  api.moveEntries.mock.calls.map(([, entries]) =>
    entries.map(({ from, to }) => `${from} > ${to}`).join(', '),
  )
/** Waits until all that was asked for is done, by which as many moves as `count` were taken back. */
const takenBack = async (count: number) => {
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(toast.info.mock.calls.filter(([title]) => title === 'Moved back')).toHaveLength(count)
}
/** What a move that every entry made says. */
const moved: MoveEntriesResult = { kind: 'moved', failed: [], changed: [], unchanged: [] }
const changesIn = (document: string): AddressChanges => ({
  document,
  addresses: [{ from: 'a.md', to: 'docs/a.md' }],
})
/** What the editors of the tabs hold. */
const held = () =>
  tabs().map(({ path, content }) => [path, content.kind === 'text' && content.text.local])

describe('moving entries', () => {
  beforeEach(() => {
    // Nothing from before can be taken back.
    void useFilesStore.getState().createEntry(folder, 'new/')
    api.moveEntries.mockReset().mockResolvedValue(moved)
    api.renameEntry.mockReset().mockResolvedValue({ kind: 'renamed' })
    api.trashEntries.mockReset().mockResolvedValue({ kind: 'trashed', failed: [] })
    api.writeFile.mockReset().mockResolvedValue({ kind: 'saved', version })
    api.readFile
      .mockReset()
      .mockResolvedValue({ kind: 'text', content: 'text', version, bom: false })
    toast.info.mockReset().mockImplementation((title) => title)
    toast.warning.mockReset()
    toast.dismiss.mockReset()
  })

  it('takes the tabs of their files along, and says where they went', async () => {
    openTabs(['a.md', 'src/b.ts', 'c.md', '/home/me/d.md'])
    const moves = [
      { from: 'a.md', to: 'docs/deep/a.md' },
      { from: 'src/', to: 'docs/deep/src/' },
    ]
    expect(await useFilesStore.getState().moveEntries(folder, moves)).toEqual(moves)
    expect(api.moveEntries).toHaveBeenCalledExactlyOnceWith(folder, moves, [])
    expect(paths()).toEqual(['docs/deep/a.md', 'docs/deep/src/b.ts', 'c.md', '/home/me/d.md'])
    expect(toast.info.mock.calls).toMatchObject([
      ['Moved to "docs/deep"', { description: undefined, action: { label: 'Undo' } }],
    ])
    await move(['docs/deep/a.md', 'a.md'])
    expect(toast.info).toHaveBeenLastCalledWith('Moved to the top level', expect.anything())
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('tells in how many other files the links changed', async () => {
    const changed = ['docs/a.md', 'b.md', 'c.md'].map(changesIn)
    api.moveEntries.mockResolvedValue({ ...moved, changed })
    await move(['a.md', 'docs/a.md'])
    expect(toast.info.mock.lastCall?.[1]?.description).toBe('Links in 2 other files updated')
    api.moveEntries.mockResolvedValue({ ...moved, changed: changed.slice(0, 1) })
    await move(['a.md', 'docs/a.md'])
    expect(toast.info.mock.lastCall?.[1]?.description).toBeUndefined()
  })

  it('saves what is typed in the Markdown files before, and shows their new text after', async () => {
    openTabs(['a.md', 'b.md', 'c.ts'], 'typed')
    const written: string[] = []
    api.writeFile.mockImplementation(async (_folder, path) => {
      written.push(path)
      return { kind: 'saved', version }
    })
    api.moveEntries.mockImplementation(async () => {
      expect(written.toSorted()).toEqual(['a.md', 'b.md'])
      api.readFile.mockResolvedValue({ kind: 'text', content: 'changed', version, bom: false })
      return moved
    })
    await move(['a.md', 'docs/a.md'])
    await vi.waitFor(() =>
      expect(held()).toEqual([
        ['docs/a.md', 'changed'],
        ['b.md', 'changed'],
        ['c.ts', 'typed'],
      ]),
    )
    expect(api.readFile.mock.calls.map(([, path]) => path)).toEqual(['docs/a.md', 'b.md'])
  })

  it('moves what an earlier move takes along once that one is over', async () => {
    openTabs(['a.md'])
    await Promise.all([move(['a.md', 'docs/a.md']), move(['docs/', 'src/docs/'])])
    expect(made()).toEqual(['a.md > docs/a.md', 'docs/ > src/docs/'])
    expect(paths()).toEqual(['src/docs/a.md'])
  })

  it('takes back one move after another, the last one first, and each once', async () => {
    const changed = [changesIn('b.md')]
    openTabs(['a.md', 'b.md'])
    await move(['a.md', 'docs/a.md'])
    api.moveEntries.mockResolvedValueOnce({ ...moved, changed })
    await move(['b.md', 'docs/b.md'], ['src/', 'docs/src/'])
    expect(paths()).toEqual(['docs/a.md', 'docs/b.md'])
    undo()
    await takenBack(1)
    expect(paths()).toEqual(['docs/a.md', 'b.md'])
    expect(api.moveEntries.mock.lastCall?.[2]).toEqual(changed)
    expect(toast.dismiss).toHaveBeenCalledExactlyOnceWith('Moved to "docs"')
    undo()
    await takenBack(2)
    expect(paths()).toEqual(['a.md', 'b.md'])
    undo()
    await takenBack(2)
    expect(made().slice(2)).toEqual(['docs/b.md > b.md, docs/src/ > src/', 'docs/a.md > a.md'])
  })

  it('takes back a move under way once it is over, and those before it after that', async () => {
    openTabs(['a.md'])
    await move(['a.md', 'docs/a.md'])
    const moving = Promise.withResolvers<MoveEntriesResult>()
    api.moveEntries.mockReturnValueOnce(moving.promise)
    const last = move(['docs/', 'src/docs/'])
    undo()
    undo()
    await vi.waitFor(() => expect(made()).toHaveLength(2))
    moving.resolve(moved)
    await last
    await takenBack(2)
    expect(made().slice(1)).toEqual(['docs/ > src/docs/', 'src/docs/ > docs/', 'docs/a.md > a.md'])
    expect(paths()).toEqual(['a.md'])
    // The one taken back at once says nothing of where it went.
    expect(toast.info.mock.calls.map(([title]) => title)).toEqual([
      'Moved to "docs"',
      'Moved back',
      'Moved back',
    ])
  })

  it('takes back the move that a toast is about', async () => {
    await move(['a.md', 'docs/a.md'])
    const [, first] = toast.info.mock.lastCall!
    await move(['b.md', 'docs/b.md'])
    first!.action!.onClick()
    first!.action!.onClick()
    undo()
    undo()
    await takenBack(2)
    expect(made().slice(2)).toEqual(['docs/a.md > a.md', 'docs/b.md > b.md'])
  })

  it('takes back none from before an entry was created, renamed or deleted, or the folder left', async () => {
    const { createEntry, renameEntry, requestDelete, answerDelete, closeFolderFiles } =
      useFilesStore.getState()
    const changes = [
      () => createEntry(folder, 'c.md'),
      () => renameEntry(folder, 'c.md', 'd.md'),
      async () => {
        requestDelete(folder, ['d.md'])
        answerDelete(true)
      },
      async () => closeFolderFiles(folder.projectRoot),
    ]
    for (const [index, change] of changes.entries()) {
      await move(['a.md', 'docs/a.md'])
      await change()
      undo()
      await move(['b.md', 'docs/b.md'])
      undo()
      undo()
      await takenBack(index + 1)
      expect(made().slice(3 * index)).toEqual([
        'a.md > docs/a.md',
        'b.md > docs/b.md',
        'docs/b.md > b.md',
      ])
    }
  })

  it('says why entries did not move, and goes on with the others', async () => {
    openTabs(['a.md', 'b.md'])
    const message = '"docs/a.md" already exists.'
    api.moveEntries.mockResolvedValueOnce({ ...moved, failed: [{ entry: 'a.md', message }] })
    const moves = [
      { from: 'a.md', to: 'docs/a.md' },
      { from: 'b.md', to: 'docs/b.md' },
    ]
    expect(await useFilesStore.getState().moveEntries(folder, moves)).toEqual([moves[1]])
    expect(paths()).toEqual(['a.md', 'docs/b.md'])
    expect(toast.error.mock.calls).toEqual([['Could not move "a.md".', { description: message }]])
    undo()
    await takenBack(1)
    expect(made().slice(1)).toEqual(['docs/b.md > b.md'])
    expect(paths()).toEqual(['a.md', 'b.md'])
  })

  it('says how many did not move, and nothing else when none did', async () => {
    openTabs(['a.md'])
    api.moveEntries.mockRejectedValueOnce(new Error('not connected'))
    expect(await move(['a.md', 'docs/a.md'], ['src/', 'docs/src/'])).toEqual([])
    expect(paths()).toEqual(['a.md'])
    expect(toast.error.mock.calls).toEqual([
      ['Could not move 2 items.', { description: 'not connected' }],
    ])
    expect(toast.info).not.toHaveBeenCalled()
    undo()
    await takenBack(0)
    expect(made()).toHaveLength(1)
  })

  it('leaves its name to a tab still open, whose file is gone', async () => {
    openTabs(['a.md', 'docs/a.md', 'b.md'])
    await move(['a.md', 'docs/a.md'], ['b.md', 'docs/b.md'])
    expect(made()).toEqual(['b.md > docs/b.md'])
    expect(paths()).toEqual(['a.md', 'docs/a.md', 'docs/b.md'])
    expect(toast.error.mock.calls).toEqual([
      ['Could not move "a.md".', { description: '"docs/a.md" already exists.' }],
    ])
  })

  it('names the files whose links could not be updated, as long as they are few', async () => {
    const unchanged = ['b.md', 'c/d.md']
    api.moveEntries.mockResolvedValueOnce({ ...moved, unchanged })
    await move(['a.md', 'docs/a.md'])
    const title = 'The links in these files could not be updated.'
    expect(toast.warning.mock.calls).toEqual([[title, { description: 'b.md, c/d.md' }]])
    const many = Array.from({ length: 9 }, (_, index) => `${index}.md`)
    api.moveEntries.mockResolvedValueOnce({ ...moved, unchanged: many })
    await move(['b.md', 'docs/b.md'])
    expect(toast.warning).toHaveBeenLastCalledWith(title, {
      description: '0.md, 1.md, 2.md, 3.md, 4.md…',
    })
  })
})

/** The file whose changes the user is asked whether to discard. */
const askedAbout = () => useFilesStore.getState().discarding?.path

describe('closing files', () => {
  const { closeTab, confirmDiscard, cancelDiscard, askNextDiscard } = useFilesStore.getState()
  const close = (...closing: string[]) =>
    Promise.all(closing.map((path) => closeTab(folder.projectRoot, path)))

  beforeEach(() => {
    cancelDiscard()
    openTabs(['a.ts', 'b.ts', 'c.ts'], 'edited')
    api.writeFile.mockReset().mockResolvedValue({ kind: 'error', message: 'Read-only' })
  })

  it('saves their edits first, and asks nothing', async () => {
    api.writeFile.mockResolvedValue({ kind: 'saved', version })
    await close('a.ts', 'c.ts')
    expect(api.writeFile.mock.calls.map(([, path, content]) => [path, content])).toEqual([
      ['a.ts', 'edited'],
      ['c.ts', 'edited'],
    ])
    expect(paths()).toEqual(['b.ts'])
    expect(askedAbout()).toBeUndefined()
  })

  it('asks about one after another whose edits cannot be saved', async () => {
    await close('a.ts', 'b.ts', 'c.ts')
    expect(askedAbout()).toBe('a.ts')
    confirmDiscard()
    // The next question comes once this one no longer shows.
    expect(askedAbout()).toBeUndefined()
    expect(paths()).toEqual(['b.ts', 'c.ts'])
    await askNextDiscard()
    expect(askedAbout()).toBe('b.ts')
    confirmDiscard()
    await askNextDiscard()
    expect(askedAbout()).toBe('c.ts')
    confirmDiscard()
    await askNextDiscard()
    expect(paths()).toEqual([])
    expect(askedAbout()).toBeUndefined()
  })

  it('keeps those not asked about yet once the user keeps one', async () => {
    await close('a.ts', 'b.ts', 'c.ts')
    confirmDiscard()
    await askNextDiscard()
    cancelDiscard()
    await askNextDiscard()
    expect(askedAbout()).toBeUndefined()
    expect(paths()).toEqual(['b.ts', 'c.ts'])
  })

  it('asks nothing about one that can be saved by then, or has closed', async () => {
    await close('a.ts', 'b.ts', 'c.ts')
    openTabs(['a.ts', 'b.ts'], 'edited')
    api.writeFile.mockResolvedValue({ kind: 'saved', version })
    confirmDiscard()
    await askNextDiscard()
    expect(askedAbout()).toBeUndefined()
    expect(paths()).toEqual([])
    expect(api.writeFile).toHaveBeenLastCalledWith(folder, 'b.ts', 'edited', version, false)
  })
})
