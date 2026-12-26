import type { FileTreeOptions } from '@pierre/trees'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  isFolderPath,
  parentPath,
  renamedPath,
  type EntryMove,
  type ListFolderResult,
  type PanelFolder,
} from '../../shared/files'
import { FolderTree, type FolderTreeOptions } from './folder-tree'

const { api, trees } = vi.hoisted(() => ({
  api: {
    listFolder: vi.fn<(folder: PanelFolder, directory: string) => Promise<ListFolderResult>>(),
  },
  trees: { options: null as FileTreeOptions | null },
}))
vi.mock('../lib/api', () => ({ api }))
vi.mock('@pierre/trees', async (importOriginal) => {
  const original = await importOriginal<typeof import('@pierre/trees')>()
  return {
    ...original,
    FileTree: class extends original.FileTree {
      constructor(options: FileTreeOptions) {
        super(options)
        trees.options = options
      }
    },
  }
})

const folder: PanelFolder = { projectRoot: '/work/notes', worktreePath: null }

/** The entries on disk. */
let disk: Set<string>

/** Moves an entry on disk with what is in it, unless its name is taken there or that folder is gone. */
function moveOnDisk({ from, to }: EntryMove): boolean {
  const into = parentPath(to)
  if (!disk.has(from) || disk.has(to) || (into !== '' && !disk.has(into))) return false
  disk = new Set([...disk].map((entry) => renamedPath(entry, from, to) ?? entry))
  return true
}

const options = {
  onExpandedChange: vi.fn<FolderTreeOptions['onExpandedChange']>(),
  create: vi.fn<FolderTreeOptions['create']>(),
  rename: vi.fn<FolderTreeOptions['rename']>(),
  move: vi.fn<FolderTreeOptions['move']>(),
  refused: vi.fn<FolderTreeOptions['refused']>(),
}

/** The tree of a folder with the entries `entries`, those of its folders `open` shown. */
async function treeOf(entries: string[], open: string[] = []): Promise<FolderTree> {
  disk = new Set(entries)
  const tree = new FolderTree(folder, options)
  await vi.waitFor(() => expect(shown(tree, entries.slice(0, 1))).toHaveLength(1))
  for (const directory of open) {
    const row = tree.model.getItem(directory)
    if (row !== null && 'expand' in row) row.expand()
    await vi.waitFor(() => expect(api.listFolder).toHaveBeenCalledWith(folder, directory))
    await settled()
  }
  return tree
}

/** Those of `entries` that the tree has rows of. */
const shown = (tree: FolderTree, entries: string[]) =>
  entries.filter((entry) => tree.model.getItem(entry)?.getPath() === entry)
/** Waits until the listings under way are done. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 5))
/** Drags entries of the tree, as the tree says when that begins. */
const drag = (...entries: string[]) => {
  const { dragAndDrop } = trees.options!
  expect(typeof dragAndDrop === 'object' && dragAndDrop.canDrag?.(entries)).toBe(true)
}

/** Opens the folders `folders` of the tree, which are listed then. */
const open = async (tree: FolderTree, ...folders: string[]) => {
  for (const directory of folders) {
    const row = tree.model.getItem(directory)
    if (row !== null && 'expand' in row) row.expand()
    await settled()
  }
}
/** The row that takes the name of a new entry, which is selected. */
const rowOf = (tree: FolderTree): string => {
  const selected = tree.model.getSelectedPaths()
  expect(selected).toHaveLength(1)
  return selected[0]!
}
/** Takes that row away, as the tree does on Escape. */
const cancel = (tree: FolderTree) => {
  const row = rowOf(tree)
  tree.model.remove(row, { recursive: isFolderPath(row) })
}
/** Takes the name typed into it, as the tree does. */
const name = (tree: FolderTree, typed: string) => {
  const row = rowOf(tree)
  const isFolder = isFolderPath(row)
  const to = `${parentPath(row)}${typed}`
  const { renaming } = trees.options!
  if (typeof renaming === 'object')
    renaming.onRename?.({ sourcePath: row.replace(/\/$/, ''), destinationPath: to, isFolder })
  tree.model.move(row, isFolder ? `${to}/` : to)
}

/** The field of a new entry's row, which takes the keyboard focus, and what the tree takes from it. */
const readyField = (tree: FolderTree) => {
  const field = Object.assign(new EventTarget(), { value: ' ' }) as HTMLInputElement
  const taken: string[] = []
  field.addEventListener('input', () => taken.push(field.value))
  tree.readyNameField(field)
  expect(taken).toEqual([''])
  return { field, taken }
}
const enter = ({ isComposing = false } = {}) =>
  Object.assign(new Event('keydown'), { key: 'Enter', isComposing })

beforeEach(() => {
  api.listFolder.mockReset().mockImplementation(async (_folder, directory) => ({
    kind: 'listed',
    entries: [...disk]
      .filter((entry) => parentPath(entry) === directory)
      .map((entry) => ({
        name: entry.slice(directory.length).replace(/\/$/, ''),
        directory: isFolderPath(entry),
      })),
  }))
  options.onExpandedChange.mockReset()
  options.create.mockReset().mockImplementation(async (entry) => {
    disk.add(entry)
    return true
  })
  options.move.mockReset().mockImplementation(async (moves) => moves.filter(moveOnDisk))
})

describe('moving entries', () => {
  it('shows them where they go at once', async () => {
    const tree = await treeOf(['a.md', 'b.md', 'docs/', 'docs/c.md'], ['docs/'])
    const work = Promise.withResolvers<readonly EntryMove[]>()
    const moves = [
      { from: 'a.md', to: 'docs/a.md' },
      { from: 'b.md', to: 'docs/b.md' },
    ]
    const moving = tree.moveEntries(moves, () => work.promise)
    expect(shown(tree, ['a.md', 'b.md', 'docs/a.md', 'docs/b.md'])).toEqual([
      'docs/a.md',
      'docs/b.md',
    ])
    // One of them could not move after all.
    moveOnDisk(moves[0]!)
    work.resolve(moves.slice(0, 1))
    await moving
    expect(shown(tree, ['a.md', 'b.md', 'docs/a.md', 'docs/b.md'])).toEqual(['b.md', 'docs/a.md'])
    await settled()
    expect(shown(tree, ['a.md', 'b.md', 'docs/a.md', 'docs/b.md'])).toEqual(['b.md', 'docs/a.md'])
  })

  it('leaves those that go out of sight selected no more', async () => {
    const tree = await treeOf(['a.md', 'b.md', 'docs/', 'docs/c.md', 'src/', 'src/d.md'], ['src/'])
    for (const path of ['a.md', 'b.md']) tree.model.getItem(path)?.select()
    const moves = [
      { from: 'a.md', to: 'docs/a.md' },
      { from: 'b.md', to: 'src/b.md' },
    ]
    await tree.moveEntries(moves, options.move)
    expect(tree.model.getSelectedPaths()).toEqual(['src/b.md'])
  })

  it('goes on with a folder that is open where it is then', async () => {
    const entries = ['a/', 'a/b/', 'a/b/c.md', 'docs/', 'docs/d.md']
    const tree = await treeOf(entries, ['docs/', 'a/', 'a/b/'])
    expect(tree.expandedFolders().toSorted()).toEqual(['', 'a/', 'a/b/', 'docs/'])
    await tree.moveEntries([{ from: 'a/', to: 'docs/a/' }], options.move)
    await settled()
    expect(tree.expandedFolders().toSorted()).toEqual(['', 'docs/', 'docs/a/', 'docs/a/b/'])
    disk.add('docs/a/b/new.md')
    tree.refresh('docs/a/b/')
    await settled()
    expect(shown(tree, ['a/', 'docs/a/b/c.md', 'docs/a/b/new.md'])).toEqual([
      'docs/a/b/c.md',
      'docs/a/b/new.md',
    ])
  })

  it('keeps the rows of those whose name is taken', async () => {
    const entries = ['a.md', 'b/', 'b/a.md', 'c/', 'c/a.md', 'docs/', 'docs/d.md']
    const tree = await treeOf(entries, ['b/', 'c/', 'docs/'])
    // Two of one name: the first gets it.
    const moves = [
      { from: 'b/a.md', to: 'docs/a.md' },
      { from: 'c/a.md', to: 'docs/a.md' },
    ]
    await tree.moveEntries(moves, options.move)
    await settled()
    expect(shown(tree, [...entries, 'docs/a.md'])).toEqual([
      'a.md',
      'b/',
      'c/',
      'c/a.md',
      'docs/',
      'docs/d.md',
      'docs/a.md',
    ])
    await tree.moveEntries([{ from: 'a.md', to: 'docs/a.md' }], options.move)
    await settled()
    expect(shown(tree, ['a.md', 'docs/a.md'])).toEqual(['a.md', 'docs/a.md'])
  })

  it('shows what is on disk when a folder is gone', async () => {
    const tree = await treeOf(['a/', 'a/b.md', 'docs/', 'docs/d.md'], ['a/', 'docs/'])
    await tree.moveEntries([{ from: 'a/b.md', to: 'docs/b.md' }], options.move)
    disk.delete('a/')
    tree.refresh('')
    await settled()
    // Taken back: it has no folder to go in.
    await tree.moveEntries([{ from: 'docs/b.md', to: 'a/b.md' }], options.move)
    await settled()
    expect(shown(tree, ['a/', 'a/b.md', 'docs/', 'docs/b.md'])).toEqual(['docs/', 'docs/b.md'])
  })
})

describe('dragging entries', () => {
  it('takes them to another folder, not to theirs or into themselves', async () => {
    const tree = await treeOf(['a.md', 'docs/', 'docs/b.md', 'docs/deep/', 'src/'], ['docs/'])
    const takes = (...into: string[]) => into.filter((directory) => tree.canDropInto(directory))
    drag('a.md')
    expect(takes('', 'docs/', 'docs/deep/', 'src/')).toEqual(['docs/', 'docs/deep/', 'src/'])
    drag('docs/b.md')
    expect(takes('', 'docs/', 'docs/deep/', 'src/')).toEqual(['', 'docs/deep/', 'src/'])
    drag('docs/')
    expect(takes('', 'docs/', 'docs/deep/', 'src/')).toEqual(['src/'])
    // Of several, those that are there already stay.
    drag('a.md', 'docs/b.md')
    expect(takes('', 'docs/', 'src/')).toEqual(['', 'docs/', 'src/'])
    void tree.dropInto('')
    await settled()
    expect(options.move).toHaveBeenCalledExactlyOnceWith([{ from: 'docs/b.md', to: 'b.md' }])
    expect(takes('', 'docs/', 'src/')).toEqual([])
  })

  it('takes none that are dragged in the tree of another folder', async () => {
    const tree = await treeOf(['a.md', 'docs/'])
    const other = await treeOf(['a.md', 'docs/'])
    drag('a.md')
    expect(tree.canDropInto('docs/')).toBe(false)
    expect(other.canDropInto('docs/')).toBe(true)
    await tree.dropInto('docs/')
    expect(options.move).not.toHaveBeenCalled()
  })

  it('reads a folder before what is dropped in it shows there', async () => {
    const tree = await treeOf(['a/', 'docs/', 'docs/b.md'])
    const seen: string[][] = []
    options.move.mockImplementation(async (moves) => {
      seen.push(shown(tree, ['a/', 'docs/a/', 'docs/b.md']))
      return moves.filter(moveOnDisk)
    })
    drag('a/')
    await tree.dropInto('docs/')
    expect(seen).toEqual([['docs/a/', 'docs/b.md']])
  })
})

describe('a new entry', () => {
  const entries = ['a.md', 'docs/', 'docs/b.md', 'docs/deep/', 'docs/deep/c.md', 'src/']

  it('goes in the folder selected, beside the file selected, or at the top', async () => {
    const tree = await treeOf(entries, ['docs/'])
    for (const [selected, into] of [
      ['docs/', 'docs/'],
      ['docs/b.md', 'docs/'],
      ['docs/deep/', 'docs/deep/'],
      ['a.md', ''],
      [null, ''],
    ] as const) {
      tree.select(selected)
      await tree.startCreating('file')
      expect(parentPath(rowOf(tree))).toBe(into)
      expect(tree.isNamingNewEntry).toBe(true)
      cancel(tree)
      expect(tree.isNamingNewEntry).toBe(false)
    }
  })

  it('goes in the folder of the one that has the keyboard focus among several', async () => {
    const tree = await treeOf(entries, ['docs/'])
    for (const path of ['a.md', 'docs/b.md']) tree.model.getItem(path)?.select()
    tree.model.focusPath('docs/b.md')
    await tree.startCreating('file')
    expect(parentPath(rowOf(tree))).toBe('docs/')
  })

  it('leaves selected what was when it is not made after all', async () => {
    const tree = await treeOf(entries, ['docs/'])
    tree.select('docs/b.md')
    await tree.startCreating('folder')
    cancel(tree)
    expect(tree.model.getSelectedPaths()).toEqual(['docs/b.md'])
    options.create.mockResolvedValueOnce(false)
    await tree.startCreating('file')
    name(tree, 'new.md')
    expect(tree.model.getSelectedPaths()).toEqual(['docs/new.md'])
    await settled()
    expect(shown(tree, ['docs/b.md', 'docs/new.md'])).toEqual(['docs/b.md'])
    expect(tree.model.getSelectedPaths()).toEqual(['docs/b.md'])
  })

  it('is selected once it is made', async () => {
    const tree = await treeOf(entries)
    await tree.startCreating('file', 'docs/')
    name(tree, 'new.md')
    await settled()
    expect(options.create).toHaveBeenCalledExactlyOnceWith('docs/new.md')
    expect(shown(tree, ['docs/b.md', 'docs/new.md'])).toEqual(['docs/b.md', 'docs/new.md'])
    expect(tree.model.getSelectedPaths()).toEqual(['docs/new.md'])
  })

  it('has one row at a time, for the last one asked for, once its folder is read', async () => {
    const tree = await treeOf(entries)
    const file = tree.startCreating('file', 'docs/')
    await Promise.all([file, tree.startCreating('folder', 'src/')])
    expect(shown(tree, ['docs/b.md', 'docs/ ', 'src/ /'])).toEqual(['docs/b.md', 'src/ /'])
  })

  it('has a row that the one before it, closed just now, had not', async () => {
    const tree = await treeOf(entries)
    await tree.startCreating('file')
    const first = rowOf(tree)
    cancel(tree)
    await tree.startCreating('file')
    expect(rowOf(tree)).not.toBe(first)
    expect(rowOf(tree).trim()).toBe('')
  })

  it('has the name typed completed before the tree takes it', async () => {
    const tree = await treeOf(entries)
    await tree.startCreating('file')
    const typed = readyField(tree)
    typed.field.value = '周报 '
    typed.field.dispatchEvent(enter({ isComposing: true }))
    expect(typed.taken).toEqual([''])
    typed.field.dispatchEvent(enter())
    expect(typed.taken).toEqual(['', '周报.md'])
    const left = readyField(tree)
    left.field.dispatchEvent(new Event('blur'))
    expect(left.taken).toEqual([''])
    left.field.value = 'todo'
    left.field.dispatchEvent(new Event('blur'))
    expect(left.taken).toEqual(['', 'todo.md'])

    cancel(tree)
    await tree.startCreating('folder')
    // The tree may use a field again.
    for (const { field } of [readyField(tree), left]) {
      field.value = '周报'
      field.dispatchEvent(enter())
      expect(field.value).toBe('周报')
    }
  })
})

describe('collapsing folders', () => {
  it('leaves what is in them selected no more', async () => {
    const entries = ['a.md', 'docs/', 'docs/b.md', 'e/', 'e/f/', 'e/f/g.md']
    const tree = await treeOf(entries, ['docs/', 'e/'])
    const selected = ['a.md', 'docs/', 'docs/b.md', 'e/f/']
    for (const path of selected) tree.model.getItem(path)?.select()
    expect(tree.model.getSelectedPaths().toSorted()).toEqual(selected)
    const row = tree.model.getItem('docs/')
    if (row !== null && 'collapse' in row) row.collapse()
    // Two folders of which one holds only the other show as one row.
    expect(tree.model.getSelectedPaths().toSorted()).toEqual(['a.md', 'docs/', 'e/f/'])
  })

  it('collapses those in a collapsed folder too, all at once', async () => {
    const tree = await treeOf(['a/', 'a/b/', 'a/b/c.md', 'd/', 'd/e.md'], ['a/', 'a/b/', 'd/'])
    options.onExpandedChange.mockClear()
    tree.collapseAll()
    expect(options.onExpandedChange).toHaveBeenCalledOnce()
    expect(tree.expandedFolders()).toEqual([''])
    await open(tree, 'a/')
    expect(tree.expandedFolders()).toEqual(['', 'a/'])
  })
})

describe('showing where a file is', () => {
  const entries = ['a.md', 'docs/', 'docs/b.md', 'docs/deep/', 'docs/deep/c.md', 'src/', 'src/d.md']

  it('opens the folders it is in, and selects it', async () => {
    const tree = await treeOf(entries, ['src/'])
    tree.select('a.md')
    await tree.reveal('docs/deep/c.md')
    expect(tree.expandedFolders().toSorted()).toEqual(['', 'docs/', 'docs/deep/', 'src/'])
    expect(tree.model.getSelectedPaths()).toEqual(['docs/deep/c.md'])
    expect(tree.model.getFocusedPath()).toBe('docs/deep/c.md')
  })

  it('finds it by a path that writes its names another way', async () => {
    const tree = await treeOf(['Cafe\u0301/', 'Cafe\u0301/Menu.md', 'Cafe\u0301/menu.md'])
    await tree.reveal('caf\u00e9/menu.md')
    expect(tree.model.getSelectedPaths()).toEqual(['Cafe\u0301/menu.md'])
    await tree.reveal('caf\u00e9/MENU.MD')
    expect(tree.model.getSelectedPaths()).toEqual(['Cafe\u0301/Menu.md'])
  })

  it('finds one that came into a folder while that was collapsed', async () => {
    const tree = await treeOf(entries, ['docs/'])
    tree.collapseAll()
    disk.add('docs/new.md')
    await tree.reveal('docs/new.md')
    expect(tree.model.getSelectedPaths()).toEqual(['docs/new.md'])
  })

  it('changes nothing when it is not there', async () => {
    const tree = await treeOf(entries)
    tree.select('a.md')
    for (const path of ['docs/deep/gone.md', 'gone/c.md', 'docs/deep', 'a.md/b.md']) {
      await tree.reveal(path)
    }
    expect(tree.expandedFolders()).toEqual([''])
    expect(tree.model.getSelectedPaths()).toEqual(['a.md'])
  })

  it('waits for a folder that is being read, and gives way to one asked for since', async () => {
    const tree = await treeOf(entries)
    const list = api.listFolder.getMockImplementation()!
    let reading = Promise.withResolvers<void>()
    api.listFolder.mockImplementation(async (of, directory) => {
      if (directory === 'docs/' || directory === 'src/') await reading.promise
      return list(of, directory)
    })
    await open(tree, 'docs/')
    const revealing = tree.reveal('docs/b.md')
    await settled()
    expect(tree.model.getSelectedPaths()).toEqual([])
    reading.resolve()
    await revealing
    expect(tree.model.getSelectedPaths()).toEqual(['docs/b.md'])

    reading = Promise.withResolvers<void>()
    const late = tree.reveal('src/d.md')
    await tree.reveal('a.md')
    reading.resolve()
    await late
    expect(tree.model.getSelectedPaths()).toEqual(['a.md'])
    expect(tree.expandedFolders().toSorted()).toEqual(['', 'docs/'])
  })
})
