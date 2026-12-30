import { describe, expect, it } from 'vitest'
import { fileMention, linkedFile, usedAs, withMentions } from './file-mentions'

describe('fileMention', () => {
  it('takes a path, and the place in it that is written after it', () => {
    expect(fileMention('src/app.ts')).toEqual({ path: 'src/app.ts', place: '', line: null })
    expect(fileMention('app.ts:12')).toEqual({ path: 'app.ts', place: ':12', line: 12 })
    expect(fileMention('src/app.ts:12:3')?.place).toBe(':12:3')
    expect(fileMention('src/app.ts:12-20')).toMatchObject({ place: ':12-20', line: 12 })
    expect(fileMention('src/app.ts#L7-L9')).toMatchObject({ place: '#L7-L9', line: 7 })
    expect(fileMention(String.raw`C:\work\app.ts:4`)).toMatchObject({
      path: String.raw`C:\work\app.ts`,
      line: 4,
    })
  })

  it('takes names files go by, and any name in a folder', () => {
    const paths = ['Makefile', '.env', 'README.md', 'bin/hoot', 'app/[id]/page.tsx', '文档/说明.md']
    expect(paths.map((path) => fileMention(path)?.path)).toEqual(paths)
  })

  it('takes spaces only in a path that starts from a folder', () => {
    expect(fileMention('/tmp/My Notes.md')?.path).toBe('/tmp/My Notes.md')
    expect(fileMention('~/My Notes.md')?.path).toBe('~/My Notes.md')
    expect(fileMention('npm run src/build.js')).toBeNull()
  })

  it('takes nothing else', () => {
    const others = [
      'useState',
      'v1.2',
      'src/',
      '..',
      '../',
      'https://a.dev/b.js',
      'node:fs',
      '',
      'a\nb.ts',
    ]
    expect(others.map(fileMention)).toEqual(others.map(() => null))
  })
})

describe('linkedFile', () => {
  it('takes the file a link leads to, whose address can have codes in it', () => {
    expect(linkedFile('src/app.ts#L12')).toEqual({ path: 'src/app.ts', place: '#L12', line: 12 })
    expect(linkedFile('/tmp/My%20Notes.md')?.path).toBe('/tmp/My Notes.md')
    expect(linkedFile('docs/100%.md')?.path).toBe('docs/100%.md')
    expect(linkedFile('file:///tmp/%E8%AF%B4%E6%98%8E.md')?.path).toBe('/tmp/说明.md')
    expect(linkedFile('file:///C:/work/app.ts')?.path).toBe('C:/work/app.ts')
  })

  it('takes no other link', () => {
    const others = ['https://a.dev/b.js', 'mailto:me@a.dev', '#usage', 'javascript:alert(1)', '']
    expect(others.map(linkedFile)).toEqual(others.map(() => null))
  })
})

/** The parts of a text, with the paths in it as `<path|place>`. */
const paths = (text: string) =>
  withMentions(text).map((part) =>
    typeof part === 'string' ? part : `<${part.path}|${part.place}>`,
  )

describe('withMentions', () => {
  it('finds the paths in a text', () => {
    expect(paths('改了src/a.ts里的颜色，见 (docs/plan.md:3)。')).toEqual([
      '改了',
      '<src/a.ts|>',
      '里的颜色，见 (',
      '<docs/plan.md|:3>',
      ')。',
    ])
    expect(paths('In ./src/app.test.ts.')).toEqual(['In ', '<./src/app.test.ts|>', '.'])
    expect(paths('/Users/me/a.ts:4:2, ~/b/c.py')).toEqual([
      '</Users/me/a.ts|:4:2>',
      ', ',
      '<~/b/c.py|>',
    ])
    expect(paths('写在README.md。')).toEqual(['写在', '<README.md|>', '。'])
  })

  it('leaves out other words, folders, numbers and parts of addresses', () => {
    for (const text of [
      'Makefile and src/lib/ of 1/2, in v1.2.',
      'and/or',
      'http://localhost:3000/src/a.js',
      '2026/12.30',
      '',
    ]) {
      expect(withMentions(text)).toEqual(text === '' ? [] : [text])
    }
  })
})

describe('usedAs', () => {
  const used = ['/work/src/ui/button.tsx', '/work/src/a/index.ts', '/work/src/b/index.ts']

  it('takes a name, or the end of a path, for the one file it can mean', () => {
    expect(usedAs('button.tsx', used)).toBe(used[0])
    expect(usedAs('./ui/button.tsx', used)).toBe(used[0])
    expect(usedAs('b/index.ts', [...used, ...used])).toBe(used[2])
    expect(usedAs('app.ts', [String.raw`C:\work\app.ts`])).toBe(String.raw`C:\work\app.ts`)
  })

  it('takes none where several could be meant, or the path says where it starts', () => {
    expect(usedAs('index.ts', used)).toBeNull()
    expect(usedAs('tton.tsx', used)).toBeNull()
    expect(usedAs('/ui/button.tsx', used)).toBeNull()
    expect(usedAs('~/button.tsx', used)).toBeNull()
  })
})
