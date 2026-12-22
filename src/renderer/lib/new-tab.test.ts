import { describe, expect, it } from 'vitest'
import type { FoundFile } from '../../shared/files'
import {
  fileIndex,
  itemAfter,
  itemKey,
  pagesAndFiles,
  readTyped,
  searchFiles,
  typedItems,
  type NewTabItem,
} from './new-tab'

const claude: NewTabItem = {
  kind: 'agent',
  agent: {
    id: 'claude',
    harness: 'claude',
    name: 'Claude Code',
    model: 'claude-opus-5-6',
    effort: 'high',
    mark: null,
  },
}
const terminal: NewTabItem = { kind: 'terminal' }
const vite = { url: 'http://localhost:5173/', by: 'pnpm dev' }
const FILES = [
  'README.md',
  'docs/readme-draft.md',
  'src/cart/badge.tsx',
  'src/cart/badge.test.tsx',
  'src/badges/index.ts',
  'src/ui/user-badge.tsx',
  'src/app.tsx',
]
const files = fileIndex(FILES)
const offered = [claude, terminal, ...pagesAndFiles([vite], ['src/app.tsx'], 2)]

/** What is listed for a text, by key, given what is known of the file it leads to: that there is none. */
const listed = (text: string, known: { file?: FoundFile | null } = { file: null }) =>
  typedItems(readTyped(text)!, offered, files, known.file).map(itemKey)

describe('pagesAndFiles', () => {
  it('offers Browser, the pages served and the files changed last, as many as go beside the sessions', () => {
    const pages = [vite, { url: 'http://localhost:6006/', by: 'Storybook' }]
    const changed = Array.from({ length: 20 }, (_, index) => `src/${index}.ts`)
    expect(pagesAndFiles(pages, changed, 2).map(itemKey)).toEqual([
      'browser',
      'page:http://localhost:5173/',
      'page:http://localhost:6006/',
      'file:src/0.ts',
      'file:src/1.ts',
      'file:src/2.ts',
    ])
    expect(pagesAndFiles(pages, changed, 9)).toHaveLength(9)
    expect(pagesAndFiles([], [], 9).map(itemKey)).toEqual(['browser'])
  })

  it('offers three pages at most', () => {
    const pages = [1, 2, 3, 4].map((port) => ({ url: `http://localhost:${port}/`, by: '' }))
    expect(pagesAndFiles(pages, [], 1)).toHaveLength(4)
  })

  it('names the folder a file is in', () => {
    expect(pagesAndFiles([], ['README.md', 'src/cart/badge.tsx'], 1).slice(1)).toEqual([
      { kind: 'file', path: 'README.md', folder: '' },
      { kind: 'file', path: 'src/cart/badge.tsx', folder: 'src/cart' },
    ])
  })
})

describe('searchFiles', () => {
  it('lists the file named so first, then those whose names start so, then the others', () => {
    expect(searchFiles(files, ['badge.tsx'])).toEqual([
      'src/cart/badge.tsx',
      'src/ui/user-badge.tsx',
    ])
    expect(searchFiles(files, ['badge'])).toEqual([
      'src/cart/badge.tsx',
      'src/cart/badge.test.tsx',
      'src/ui/user-badge.tsx',
      'src/badges/index.ts',
    ])
  })

  it('looks for every word anywhere in the path', () => {
    expect(searchFiles(files, ['cart', 'test'])).toEqual(['src/cart/badge.test.tsx'])
    expect(searchFiles(files, ['cart/badge'])).toEqual([
      'src/cart/badge.tsx',
      'src/cart/badge.test.tsx',
    ])
    expect(searchFiles(files, ['cart', 'readme'])).toEqual([])
    expect(searchFiles(files, [])).toEqual([])
  })

  it('lists the best eight of many', () => {
    const many = Array.from({ length: 500 }, (_, index) => `deep/down/in/x${500 - index}.ts`)
    expect(searchFiles(fileIndex([...many, 'x.ts']), ['x'])).toEqual([
      'x.ts',
      ...[1, 2, 3, 4, 5, 6, 7].map((index) => `deep/down/in/x${index}.ts`),
    ])
  })
})

describe('readTyped', () => {
  it('is nothing for an empty field', () => {
    expect(readTyped('  ')).toBeNull()
  })

  it.each([
    ['localhost:5173', 'http://localhost:5173/'],
    ['127.0.0.1:8080/admin', 'http://127.0.0.1:8080/admin'],
    ['http://example.com/a', 'http://example.com/a'],
    ['https://example.com', 'https://example.com/'],
    // Still being typed.
    ['https://', null],
  ])('takes %j for an address', (text, url) => {
    expect(readTyped(text)).toMatchObject({ url, isAddress: true, isPath: false })
  })

  it('takes what may name a site or a file for either', () => {
    expect(readTyped('example.com')).toMatchObject({
      url: 'https://example.com/',
      isAddress: false,
      isPath: false,
    })
    expect(readTyped('docs.astro.build/en')).toMatchObject({ isAddress: false, isPath: true })
  })

  it.each([
    ['src/App.tsx:12:3', ['src/app.tsx']],
    ['"src/app.tsx"', ['src/app.tsx']],
    ['./src/app.tsx', ['src/app.tsx']],
    ['My\\ Notes.md', ['my', 'notes.md']],
    ['src\\app.tsx', ['src/app.tsx']],
    ['cart  badge', ['cart', 'badge']],
  ])('looks for the files %j names', (text, words) => {
    expect(readTyped(text)?.words).toEqual(words)
  })
})

describe('typedItems', () => {
  it('finds sessions, pages and files by a few letters', () => {
    expect(listed('claude')).toEqual(['agent:claude'])
    expect(listed('opus')).toEqual(['agent:claude'])
    expect(listed('term')).toEqual(['terminal'])
    expect(listed('5173')).toEqual(['page:http://localhost:5173/'])
    expect(listed('pnpm')).toEqual(['page:http://localhost:5173/'])
    // The one changed last once, though its name is found too.
    expect(listed('app')).toEqual(['file:src/app.tsx'])
    expect(listed('nothing')).toEqual([])
  })

  it('lists the file a path leads to first', () => {
    const badge = { path: 'src/cart/badge.tsx', folder: 'src/cart' }
    expect(listed('src/cart/badge.tsx', { file: badge })).toEqual(['file:src/cart/badge.tsx'])
    const notes = { path: '/Users/me/app.md', folder: '~' }
    expect(listed('~/app.md', { file: notes })).toEqual(['file:/Users/me/app.md'])
  })

  it('offers the page served now that an address starts to name, and the address', () => {
    expect(listed('localhost')).toEqual(['page:http://localhost:5173/', 'page:http://localhost/'])
    expect(listed('localhost:5173')).toEqual(['page:http://localhost:5173/'])
    expect(listed('localhost:3000')).toEqual(['page:http://localhost:3000/'])
    expect(listed('https://')).toEqual([])
  })

  it('takes a name for that of a site only when no file has it', () => {
    expect(listed('example.com')).toEqual(['page:https://example.com/'])
    expect(listed('badge.tsx')).toEqual(['file:src/cart/badge.tsx', 'file:src/ui/user-badge.tsx'])
    expect(listed('notes.md', { file: { path: '/tmp/notes.md', folder: '/tmp' } })).toEqual([
      'file:/tmp/notes.md',
    ])
    // Not known yet.
    expect(listed('example.com', {})).toEqual([])
  })

  it('takes the path of a file here mistyped for no site', () => {
    for (const path of ['bagde.tsx', 'BAGDE.TSX', '.env', './bagde.tsx', '../shop/README.md']) {
      expect(listed(path)).toEqual([])
    }
    const folders = fileIndex(['shop.app/main.ts', 'crates/a.rs'])
    const inFolders = (text: string) => typedItems(readTyped(text)!, [], folders, null).map(itemKey)
    expect(inFolders('shop.app/mian.ts')).toEqual([])
    expect(inFolders('docs.rs')).toEqual([])
    // There is no such folder, and with its scheme it is an address.
    expect(inFolders('docs.rs/tokio')).toEqual(['page:https://docs.rs/tokio'])
    expect(inFolders('https://docs.rs')).toEqual(['page:https://docs.rs/'])
  })

  it('offers nothing that cannot be picked', () => {
    const typed = readTyped('checking')!
    expect(typedItems(typed, [{ kind: 'checking' }, { kind: 'no-agents' }], files, null)).toEqual(
      [],
    )
  })
})

describe('itemAfter', () => {
  const browser: NewTabItem = { kind: 'browser' }
  const page: NewTabItem = { kind: 'page', ...vite }
  const file: NewTabItem = { kind: 'file', path: 'a.ts', folder: '' }
  const left = [claude, terminal]
  const right = [browser, page, file]
  const columns = [left, right]

  it('goes up and down around a column', () => {
    expect(itemAfter('ArrowDown', null, columns)).toBe(claude)
    expect(itemAfter('ArrowUp', null, columns)).toBe(terminal)
    expect(itemAfter('ArrowDown', claude, columns)).toBe(terminal)
    expect(itemAfter('ArrowDown', terminal, columns)).toBe(claude)
    expect(itemAfter('ArrowUp', claude, columns)).toBe(terminal)
    expect(itemAfter('ArrowUp', browser, columns)).toBe(file)
  })

  it('goes to the same row of the other column', () => {
    expect(itemAfter('ArrowRight', null, columns)).toBe(browser)
    expect(itemAfter('ArrowLeft', null, columns)).toBe(claude)
    expect(itemAfter('ArrowRight', terminal, columns)).toBe(page)
    expect(itemAfter('ArrowLeft', page, columns)).toBe(terminal)
    // The last one of a shorter column.
    expect(itemAfter('ArrowLeft', file, columns)).toBe(terminal)
    expect(itemAfter('ArrowRight', page, columns)).toBeNull()
  })

  it('passes over what cannot be picked', () => {
    const checking: NewTabItem = { kind: 'checking' }
    const now = [[checking, terminal], right]
    expect(itemAfter('ArrowDown', null, now)).toBe(terminal)
    expect(itemAfter('ArrowUp', terminal, now)).toBe(terminal)
    expect(itemAfter('ArrowLeft', browser, now)).toBe(terminal)
  })

  it('leaves the other keys, and left and right in one list, to the field', () => {
    expect(itemAfter('a', claude, columns)).toBeNull()
    expect(itemAfter('ArrowLeft', claude, [left])).toBeNull()
    expect(itemAfter('ArrowDown', null, [[]])).toBeNull()
  })
})
