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
