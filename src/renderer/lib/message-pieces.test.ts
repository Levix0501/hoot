import { describe, expect, it } from 'vitest'
import { messagePieces } from './message-pieces'

/** The pieces of a message, each by its kind but for words, and what of it a click leads to. */
const told = (message: string) =>
  messagePieces(message).map((piece) => {
    if (piece.kind === 'words') return piece.text
    if (piece.kind === 'file') return { file: piece.mention.path }
    if (piece.kind === 'page') return { page: piece.address }
    if (piece.kind === 'folder') return { folder: piece.path }
    return { [piece.kind]: piece.text }
  })

describe('messagePieces', () => {
  it('takes the files that were dropped on the message box, as it writes their paths', () => {
    expect(told("'/me/a shot.mov' what is wrong?")).toEqual([
      { file: '/me/a shot.mov' },
      ' what is wrong?',
    ])
    expect(told('/me/notes\\(1\\).md /me/报告（终稿）.pdf ')).toEqual([
      { file: '/me/notes(1).md' },
      ' ',
      { file: '/me/报告（终稿）.pdf' },
      ' ',
    ])
    expect(told('"/me/it\'s \\$5.md"')).toEqual([{ file: "/me/it's $5.md" }])
    const [windows] = [String.raw`C:\work\a.ts "C:\my work\b.ts"`]
    expect(told(windows)).toEqual([
      { file: String.raw`C:\work\a.ts` },
      ' ',
      { file: String.raw`C:\my work\b.ts` },
    ])
  })

  it('takes those the user names, also after an at sign and among words without spaces', () => {
    expect(told('Look at @src/app.ts, ~/notes.md and @"my notes.md".')).toEqual([
      'Look at ',
      { file: 'src/app.ts' },
      ', ',
      { file: '~/notes.md' },
      ' and ',
      { file: './my notes.md' },
      '.',
    ])
    expect(told('看下/me/app.ts这个，还有 README.md。')).toEqual([
      '看下',
      { file: '/me/app.ts' },
      '这个，还有 ',
      { file: 'README.md' },
      '。',
    ])
    expect(messagePieces('src/app.ts:12:3 fails')[0]).toMatchObject({
      text: 'src/app.ts:12:3',
      mention: { path: 'src/app.ts', line: 12 },
    })
  })

  it('takes folders after an at sign alone', () => {
    expect(told('Move @src/ui/ to @"my stuff/", not src/lib/.')).toEqual([
      'Move ',
      { folder: 'src/ui/' },
      ' to ',
      { folder: 'my stuff/' },
      ', not src/lib/.',
    ])
  })

  it('takes code and pages', () => {
    expect(told('Run `pnpm test`, see https://a.dev/b?c=1). Not `half')).toEqual([
      'Run ',
      { code: '`pnpm test`' },
      ', see ',
      { page: 'https://a.dev/b?c=1' },
      '). Not `half',
    ])
    expect(told('打开https://a.dev/b。')).toEqual(['打开', { page: 'https://a.dev/b' }, '。'])
  })

  it('takes the command it starts with, which no path is', () => {
    expect(told('/review src/app.ts')).toEqual([
      { command: '/review' },
      ' ',
      { file: 'src/app.ts' },
    ])
    expect(told('/me/app.ts')).toEqual([{ file: '/me/app.ts' }])
    expect(told('! ls -la\npwd')).toEqual([{ command: '! ls -la\npwd' }])
    expect(told('Is /review one?')).toEqual(['Is ', { file: '/review' }, ' one?'])
  })

  it('leaves the rest as it is, and all of what is long', () => {
    const plain = ["Don't touch it's tests", '"Quoted" words', 'and/or 1/2', '你好！']
    for (const message of plain) expect(told(message)).toEqual([message])
    const log = 'src/app.ts fails\n'.repeat(2_000)
    expect(told(log)).toEqual([log])
  })

  it('has all of the message in its pieces', () => {
    const message = '/fix \'/me/a b.ts\' `x`, @src/c.ts. https://a.dev/! "no" d.ts:3'
    expect(
      messagePieces(message)
        .map(({ text }) => text)
        .join(''),
    ).toBe(message)
  })
})
