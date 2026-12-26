import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  CreateEntryResult,
  PanelFolder,
  ReadFileResult,
  RenameEntryResult,
} from '../../shared/files'
import { setLanguage } from '../../shared/i18n/set-language'
import type { ToastOptions } from '../lib/toast'
import { formattedView, useFilesStore, type FileTab, type OpenText } from './files-store'

const { api, toast } = vi.hoisted(() => {
  vi.stubGlobal('window', new EventTarget())
  return {
    api: {
      createEntry: vi.fn<(folder: PanelFolder, entry: string) => Promise<CreateEntryResult>>(),
      renameEntry:
        vi.fn<(folder: PanelFolder, from: string, to: string) => Promise<RenameEntryResult>>(),
      readFile: vi.fn<(folder: PanelFolder, path: string) => Promise<ReadFileResult>>(),
      watchFiles: vi.fn<() => void>(),
      onFilesChanged: vi.fn<() => void>(),
    },
    toast: { error: vi.fn<(title: string, options?: ToastOptions) => string>() },
  }
})
vi.mock('../lib/api', () => ({ api }))
vi.mock('../lib/toast', () => ({ toast }))
vi.mock('../files/folder-tree', () => ({ FolderTree: vi.fn<() => void>() }))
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

/** Opens tabs of the folder's files, whether or not the files are still there. */
const openTabs = (paths: string[]) =>
  useFilesStore.setState({
    folders: {
      [folder.projectRoot]: {
        folder,
        tabs: paths.map((path, id) => ({
          id,
          path,
          view: formattedView(path),
          content: { kind: 'text', text: text('text') },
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
