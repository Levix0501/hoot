import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CreateEntryResult, PanelFolder } from '../../shared/files'
import { setLanguage } from '../../shared/i18n/set-language'
import type { ToastOptions } from '../lib/toast'
import { useFilesStore } from './files-store'

const { api, toast } = vi.hoisted(() => {
  vi.stubGlobal('window', new EventTarget())
  return {
    api: {
      createEntry: vi.fn<(folder: PanelFolder, entry: string) => Promise<CreateEntryResult>>(),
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

/** Opens tabs of the folder's files, whether or not the files are still there. */
const openTabs = (paths: string[]) =>
  useFilesStore.setState({
    folders: {
      [folder.projectRoot]: {
        folder,
        tabs: paths.map((path, id) => ({ id, path, view: null, content: { kind: 'missing' } })),
      },
    },
  })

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
