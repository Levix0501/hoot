import { describe, expect, it } from 'vitest'
import { listedMentions, mentionIndex, mentionText, typedMention, withPicked } from './mentions'
import { messagePieces } from './message-pieces'

describe('typedMention', () => {
  it.each([
    ['@', '', 0],
    ['Look at @src/a', 'src/a', 8],
    ['(@app/(home)/page', 'app/(home)/page', 1],
    ['看下@but', 'but', 2],
    ['请看，@src', 'src', 3],
    ['이거@src', 'src', 2],
  ])('finds what is typed at the end of %j', (before, query, start) => {
    expect(typedMention(before)).toEqual({ query, start })
  })

  it.each(['', 'me@work', 'react@19', '@src/a.ts ', '@src/a.ts:12', '@src/a.ts:12-20', '@a@b'])(
    'finds none in %j',
    (before) => {
      expect(typedMention(before)).toBeNull()
    },
  )
})

describe('mentionText', () => {
  it.each([
    ['src/app.ts', '@src/app.ts'],
    ['src/ui/', '@src/ui/'],
    ['app/(home)/[id].tsx', '@app/(home)/[id].tsx'],
    ['docs/my notes.md', '@"docs/my notes.md"'],
    ['docs/报告，终稿.md', '@"docs/报告，终稿.md"'],
    ['icons/logo@2x.png', '@"icons/logo@2x.png"'],
  ])('names %j so that the message shows it', (path, text) => {
    expect(mentionText(path)).toBe(text)
    const [piece, ...others] = messagePieces(text)
    expect(others).toEqual([])
    expect(piece).toMatchObject({ kind: path.endsWith('/') ? 'folder' : 'file', text })
  })
})

describe('listedMentions', () => {
  const files = ['README.md', 'src/app.tsx', 'src/ui/button.tsx', 'src/ui/menu.tsx', 'a"b.md']
  const index = mentionIndex(files)
  const listed = (query: string, changed: string[] = []) =>
    listedMentions(query, { changed }, index).map(({ path }) => path)

  it('lists what changed last before anything is typed, then the rest, folders too', () => {
    expect(listed('', ['src/ui/menu.tsx', 'a"b.md'])).toEqual([
      'src/ui/menu.tsx',
      'src/',
      'src/ui/',
      'README.md',
      'src/app.tsx',
      'src/ui/button.tsx',
    ])
  })

  it('finds a folder by its name, and what is in it after a slash', () => {
    expect(listed('ui')[0]).toBe('src/ui/')
    expect(listed('src/ui/')).toEqual(['src/ui/menu.tsx', 'src/ui/button.tsx'])
  })

  it('finds a file by a part of its name', () => {
    expect(listed('but')).toEqual(['src/ui/button.tsx'])
    expect(listed('nothing')).toEqual([])
  })
})

describe('withPicked', () => {
  const picked = new Set(['src/app.ts', 'src/app.test.ts', 'src/ui/', 'my notes.md'])

  it('tells the picked paths from the words around them', () => {
    expect(withPicked('See @src/app.ts, @src/ui/ and @"my notes.md"', picked)).toEqual([
      'See ',
      { path: 'src/app.ts' },
      ', ',
      { path: 'src/ui/' },
      ' and ',
      { path: 'my notes.md' },
    ])
  })

  it('leaves what was not picked as it is', () => {
    const lines = ['@tiptap/react', '@src/app.tsx', '@src/ui/menu.tsx', 'x@src/app.ts', 'plain']
    for (const line of lines) expect(withPicked(line, picked)).toEqual([line])
    expect(withPicked('', picked)).toEqual([])
  })
})
