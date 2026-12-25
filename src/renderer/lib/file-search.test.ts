import { describe, expect, it } from 'vitest'
import type { FoundFile } from '../../shared/files'
import { fileIndex, listedFiles, readTyped, searchFiles } from './file-search'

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
  })

  it('lists every file without words, the shorter paths first', () => {
    expect(searchFiles(files, [])).toEqual([
      'README.md',
      'src/app.tsx',
      'src/cart/badge.tsx',
      'src/badges/index.ts',
      'docs/readme-draft.md',
      'src/ui/user-badge.tsx',
      'src/cart/badge.test.tsx',
    ])
  })

  it('lists the best fifty of many', () => {
    const many = Array.from({ length: 500 }, (_, index) => `deep/down/in/x${500 - index}.ts`)
    expect(searchFiles(fileIndex([...many, 'x.ts']), ['x'])).toEqual([
      'x.ts',
      ...Array.from({ length: 49 }, (_, index) => `deep/down/in/x${index + 1}.ts`),
    ])
  })
})

describe('readTyped', () => {
  it('is nothing for an empty field', () => {
    expect(readTyped('  ')).toBeNull()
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

  it('tells a path from a name', () => {
    expect(
      ['src/app.tsx', 'C:\\app.tsx', '~', './app.tsx'].map((text) => readTyped(text)!.isPath),
    ).toEqual([true, true, true, true])
    expect(['app.tsx', 'cart badge'].map((text) => readTyped(text)!.isPath)).toEqual([false, false])
  })
})

/** The paths listed for a text. */
const listed = (text: string, changed: string[] = [], file: FoundFile | null = null) =>
  listedFiles(readTyped(text), changed, files, file).map(({ path }) => path)

describe('listedFiles', () => {
  it('lists the files changed last before anything is typed, then the others, each once', () => {
    expect(listed('', ['src/ui/user-badge.tsx', 'README.md'])).toEqual([
      'src/ui/user-badge.tsx',
      'README.md',
      'src/app.tsx',
      'src/cart/badge.tsx',
      'src/badges/index.ts',
      'docs/readme-draft.md',
      'src/cart/badge.test.tsx',
    ])
  })

  it('lists the files found by what is typed, whenever they changed', () => {
    expect(listed('app', ['README.md'])).toEqual(['src/app.tsx'])
    expect(listed('nothing', ['README.md'])).toEqual([])
  })

  it('lists the file a path leads to first, and once', () => {
    const badge = { path: 'src/ui/user-badge.tsx', folder: 'src/ui' }
    expect(listed('src/ui/user-badge.tsx', [], badge)).toEqual(['src/ui/user-badge.tsx'])
    expect(listed('badge.tsx', [], badge)).toEqual(['src/ui/user-badge.tsx', 'src/cart/badge.tsx'])
    const notes = { path: '/Users/me/app.md', folder: '~' }
    expect(listedFiles(readTyped('~/app.md'), [], files, notes)).toEqual([notes])
  })

  it('names the folder each file is in, and lists no more than fifty', () => {
    expect(listedFiles(readTyped('app'), [], files, null)).toEqual([
      { path: 'src/app.tsx', folder: 'src' },
    ])
    expect(listedFiles(readTyped('README'), [], files, null)[0]).toEqual({
      path: 'README.md',
      folder: '',
    })
    const many = Array.from({ length: 80 }, (_, index) => `${index}.ts`)
    expect(listedFiles(null, many, files, null)).toHaveLength(50)
  })
})
