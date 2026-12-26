import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  movesInto,
  type AddressChanges,
  type EntryMove,
  type MoveEntriesResult,
} from '../../shared/files'
import { removeTestFolder } from '../test-support'
import { writeTextFile } from './folder-files'
import { moveEntries } from './move-entries'

vi.mock('./folder-files', { spy: true })

type Moved = Extract<MoveEntriesResult, { kind: 'moved' }>

describe('moveEntries', () => {
  let root: string
  let folder: string

  beforeEach(() => {
    root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-move-entries-')))
    folder = path.join(root, 'notes')
    fs.mkdirSync(folder)
  })

  afterEach(async () => {
    await removeTestFolder(root)
  })

  const at = (entry: string) => path.join(folder, ...entry.split('/'))
  /** Writes files of the folder, and makes the folders they are in. */
  const write = (files: Record<string, string>) => {
    for (const [entry, content] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(at(entry)), { recursive: true })
      if (!entry.endsWith('/')) fs.writeFileSync(at(entry), content)
      else fs.mkdirSync(at(entry), { recursive: true })
    }
  }
  const read = (entry: string) => fs.readFileSync(at(entry), 'utf8')
  /** Every file of the folder, by its path from it. */
  const listed = () =>
    fs
      .readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter((entry) => !entry.isDirectory())
      .map((entry) =>
        path.relative(folder, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'),
      )
  const move = async (moves: EntryMove[], earlier: AddressChanges[] = []): Promise<Moved> => {
    const result = await moveEntries(folder, moves, listed(), earlier)
    expect(result.kind).toBe('moved')
    return result as Moved
  }
  const moveInto = (entries: string[], into: string) => move(movesInto(entries, into))
  const takeBack = (moves: EntryMove[], { changed }: Moved) =>
    move(
      moves.map(({ from, to }) => ({ from: to, to: from })),
      changed,
    )

  it("changes a moved document's links and pictures to lead where they did", async () => {
    write({
      'week.md': [
        '![Chart](chart.png "Chart") and [plan](docs/plan.md#goals).',
        '',
        '<img src="chart.png" width="100">',
        '<source srcset="chart.png 1x, docs/chart@2x.png 2x">',
        '',
        '[again]: <docs/my plan.md>',
        '',
      ].join('\n'),
      'chart.png': '',
      'docs/plan.md': '',
      'docs/my plan.md': '',
      'docs/chart@2x.png': '',
      '2026/': '',
    })
    const { failed, changed } = await moveInto(['week.md'], '2026/')
    expect(failed).toEqual([])
    expect(read('2026/week.md')).toBe(
      [
        '![Chart](../chart.png "Chart") and [plan](../docs/plan.md#goals).',
        '',
        '<img src="../chart.png" width="100">',
        '<source srcset="../chart.png 1x, ../docs/chart@2x.png 2x">',
        '',
        '[again]: <../docs/my plan.md>',
        '',
      ].join('\n'),
    )
    expect(changed.map(({ document }) => document)).toEqual(['2026/week.md'])
  })

  it('changes the documents that lead to what moved', async () => {
    write({
      'README.md': '![a](./images/a.png) ![b](images/b%20c.png?raw=true) [images](images/)\n',
      'docs/guide.md': '[a](../images/a.png)\n\n[b]: /images/b%20c.png\n',
      'docs/other.md': '[guide](guide.md), images/a.png\n',
      'images/a.png': '',
      'images/b c.png': '',
      'assets/': '',
    })
    const { changed } = await moveInto(['images/'], 'assets/')
    expect(read('README.md')).toBe(
      '![a](./assets/images/a.png) ![b](assets/images/b%20c.png?raw=true) [images](assets/images/)\n',
    )
    expect(read('docs/guide.md')).toBe(
      '[a](../assets/images/a.png)\n\n[b]: /assets/images/b%20c.png\n',
    )
    expect(read('docs/other.md')).toBe('[guide](guide.md), images/a.png\n')
    expect(changed.map(({ document }) => document).toSorted()).toEqual([
      'README.md',
      'docs/guide.md',
    ])
  })

  it('leaves alone what goes on leading where it did', async () => {
    const week = [
      '[itself](week.md#a), [chart](chart.png), [top](/README.md), [web](https://a.com/x.md)',
      '[mail](mailto:a@b.c), [here](#a), [gone](gone.md), `[chart](README.md)`',
      '',
      '```',
      '[readme](README.md)',
      '```',
      '',
    ].join('\n')
    write({ 'week.md': week, 'chart.png': '', 'README.md': '# Notes\n', '2026/': '' })
    const { changed } = await moveInto(['week.md', 'chart.png'], '2026/')
    expect(read('2026/week.md')).toBe(week)
    expect(changed).toEqual([])
  })

  it('changes what leads out of a folder that moved, and nothing else in it', async () => {
    write({
      'a/week.md': '[b](b.md) [c](sub/c.md) [top](../top.md) [itself](../a/b.md)\n',
      'a/b.md': '',
      'a/sub/c.md': '[week](../week.md) [top](../../top.md)\n',
      'top.md': '[c](a/sub/c.md)\n',
      'x/y/': '',
    })
    await moveInto(['a/'], 'x/y/')
    expect(read('x/y/a/week.md')).toBe(
      '[b](b.md) [c](sub/c.md) [top](../../../top.md) [itself](../a/b.md)\n',
    )
    expect(read('x/y/a/sub/c.md')).toBe('[week](../week.md) [top](../../../../top.md)\n')
    expect(read('top.md')).toBe('[c](x/y/a/sub/c.md)\n')
  })

  it('changes every document of a folder that moved, those that Git ignores too', async () => {
    write({
      'top.png': '',
      'drafts/a.md': '![top](../top.png)\n',
      'drafts/deep/b.md': '![top](../../top.png) [a](../a.md)\n',
      'drafts/node_modules/c.md': '![top](../../top.png)\n',
      'notes.md': '[a](drafts/a.md)\n',
      'ignored.md': '[a](drafts/a.md)\n',
      'docs/': '',
    })
    const moves = movesInto(['drafts/'], 'docs/')
    const result = await moveEntries(folder, moves, ['top.png', 'notes.md'], [])
    expect(read('docs/drafts/a.md')).toBe('![top](../../top.png)\n')
    expect(read('docs/drafts/deep/b.md')).toBe('![top](../../../top.png) [a](../a.md)\n')
    expect(read('docs/drafts/node_modules/c.md')).toBe('![top](../../top.png)\n')
    expect(read('notes.md')).toBe('[a](docs/drafts/a.md)\n')
    expect(read('ignored.md')).toBe('[a](drafts/a.md)\n')
    await takeBack(moves, result as Moved)
    expect(read('drafts/a.md')).toBe('![top](../top.png)\n')
    expect(read('drafts/deep/b.md')).toBe('![top](../../top.png) [a](../a.md)\n')
  })

  // The names that macOS gives files have their accents apart, and those that Git lists do not.
  it.runIf(process.platform === 'darwin')(
    'takes a name for the same however its accents are made up',
    async () => {
      const [apart, together] = ['cafe\u0301', 'caf\u00e9']
      write({
        'top.png': '',
        [`${apart}/プ.md`.normalize('NFD')]: '![top](../top.png)\n',
        'notes.md': `[a](${together}/プ.md)\n`,
        'docs/': '',
      })
      const moves = movesInto([`${apart}/`], 'docs/')
      const listedByGit = ['top.png', `${together}/プ.md`, 'notes.md']
      const { changed } = (await moveEntries(folder, moves, listedByGit, [])) as Moved
      expect(changed).toHaveLength(2)
      expect(read(`docs/${apart}/プ.md`)).toBe('![top](../../top.png)\n')
      expect(read('notes.md')).toBe(`[a](docs/${together}/プ.md)\n`)
    },
  )

  it('writes names as an address can have them, the way the address there has them', async () => {
    write({
      'a.md': [
        '[bare](周报.md) [encoded](%E5%91%A8%E6%8A%A5.md) [bracketed](<周报.md>)',
        '<img src="周报.md"> <a href=周报.md>x</a>',
        '',
        '| a |',
        '| - |',
        '| [cell](周报.md) |',
        '',
      ].join('\n'),
      '周报.md': '',
      "我的 (笔记) 50%/A&B's #1/": '',
    })
    const moves = movesInto(['周报.md'], "我的 (笔记) 50%/A&B's #1/")
    const result = await move(moves)
    const bare = "我的%20(笔记)%2050%25/A&B's%20%231/周报.md"
    const encoded =
      '%E6%88%91%E7%9A%84%20(%E7%AC%94%E8%AE%B0)%2050%25/A%26B%27s%20%231/%E5%91%A8%E6%8A%A5.md'
    const html = '我的%20(笔记)%2050%25/A%26B%27s%20%231/周报.md'
    expect(read('a.md')).toBe(
      [
        `[bare](${bare}) [encoded](${encoded}) [bracketed](<我的 (笔记) 50%25/A&B's %231/周报.md>)`,
        `<img src="${html}"> <a href=${html}>x</a>`,
        '',
        '| a |',
        '| - |',
        `| [cell](${bare}) |`,
        '',
      ].join('\n'),
    )
    await takeBack(moves, result)
    expect(read('a.md')).toContain('[encoded](%E5%91%A8%E6%8A%A5.md) [bracketed](<周报.md>)')
  })

  it('writes a name that ends an address in Markdown so that it does not', async () => {
    write({ 'a.md': '[b](b.md) [c](<b.md>)\n', 'b.md': '' })
    // A name Windows does not take: nothing moves there.
    if (process.platform === 'win32') return
    write({ 'x) <y> \\z/': '' })
    await moveInto(['b.md'], 'x) <y> \\z/')
    expect(read('a.md')).toBe('[b](x\\)%20%3Cy%3E%20%5Cz/b.md) [c](<x) %3Cy%3E %5Cz/b.md>)\n')
  })

  it('takes a move back to the letter', async () => {
    const files = {
      'a/week.md': '![](./chart.png) ![](chart.png) ![](sub/../chart.png) ![](/a/chart.png)\n',
      'a/chart.png': '',
      'a/sub/plan.md': '[week](../week.md) and [again](.././week.md)\r\n',
      'top.md': '\uFEFF# Top\r\n\r\n[week](a//week.md)\r\n',
      'b/c/': '',
    }
    write(files)
    const moves = movesInto(['a/week.md'], 'b/c/')
    const result = await move(moves)
    expect(read('b/c/week.md')).toBe(
      '![](../../a/chart.png) ![](../../a/chart.png) ![](../../a/chart.png) ![](/a/chart.png)\n',
    )
    expect(read('a/sub/plan.md')).toBe(
      '[week](../../b/c/week.md) and [again](../../b/c/week.md)\r\n',
    )
    expect(read('top.md')).toBe('\uFEFF# Top\r\n\r\n[week](b/c/week.md)\r\n')

    // Also what was written since goes on leading where it does.
    fs.appendFileSync(at('b/c/week.md'), '[new](../../top.md)\n')
    const { changed } = await takeBack(moves, result)
    expect(read('a/week.md')).toBe(`${files['a/week.md']}[new](../top.md)\n`)
    expect(read('a/sub/plan.md')).toBe(files['a/sub/plan.md'])
    expect(read('top.md')).toBe(files['top.md'])
    expect(changed).toHaveLength(3)
  })

  it('takes back only the addresses that changed', async () => {
    const week = '[near](plan.md) [far](../a/plan.md) [near](plan.md) [far](../a/plan.md)\n'
    write({ 'a/week.md': week, 'a/plan.md': '', 'b/': '' })
    const moves = [{ from: 'a/', to: 'b/c/' }]
    const result = await move(moves)
    expect(read('b/c/week.md')).toBe(week.replaceAll('../a/plan.md', 'plan.md'))
    await takeBack(moves, result)
    expect(read('a/week.md')).toBe(week)
  })

  it('goes on leading out of the folder', async () => {
    fs.mkdirSync(path.join(root, 'shared'))
    fs.writeFileSync(path.join(root, 'shared', 'a.png'), '')
    write({ 'week.md': '![](../shared/a.png) ![](../shared/b.png)\n', '2026/': '' })
    await moveInto(['week.md'], '2026/')
    expect(read('2026/week.md')).toBe('![](../../shared/a.png) ![](../shared/b.png)\n')
  })

  it('moves what it can, and says why it cannot move the rest', async () => {
    write({
      'a.md': '',
      'b.md': '',
      'c/b.md': 'Another\n',
      'top.md': '[a](a.md) [b](b.md) [d](d.md)\n',
    })
    const { failed } = await move([
      ...movesInto(['a.md', 'b.md'], 'c/'),
      { from: 'd.md', to: 'c/d.md' },
      { from: 'b.md', to: 'gone/b.md' },
      { from: 'c/', to: 'c/c/' },
    ])
    expect(failed).toEqual([
      { entry: 'b.md', message: '"c/b.md" already exists.' },
      { entry: 'd.md', message: '"d.md" is no longer there.' },
      { entry: 'b.md', message: '"gone" is no longer there.' },
      { entry: 'c/', message: '"c/" cannot go into itself.' },
    ])
    expect(read('c/b.md')).toBe('Another\n')
    expect(read('top.md')).toBe('[a](c/a.md) [b](b.md) [d](d.md)\n')
  })

  it('leaves what a link leads to for the document itself', async () => {
    write({ 'AGENTS.md': '[a](a.md)\n', 'a.md': '', 'docs/': '' })
    try {
      fs.symlinkSync('AGENTS.md', at('CLAUDE.md'))
    } catch {
      return // Windows without the right to make links.
    }
    const { changed } = await moveInto(['a.md'], 'docs/')
    expect(changed.map(({ document }) => document)).toEqual(['AGENTS.md'])
    expect(fs.readlinkSync(at('CLAUDE.md'))).toBe('AGENTS.md')
    expect(read('CLAUDE.md')).toBe('[a](docs/a.md)\n')
  })

  it('keeps what something else writes in a document meanwhile', async () => {
    write({ 'top.md': '[a](a.md)\n', 'a.md': '', 'docs/': '' })
    const actual = await vi.importActual<typeof import('./folder-files')>('./folder-files')
    // Between when it was read and when it is written.
    vi.mocked(writeTextFile).mockImplementationOnce((...args) => {
      fs.writeFileSync(at('top.md'), 'More: [again](a.md)\n')
      return actual.writeTextFile(...args)
    })
    const { changed, unchanged } = await moveInto(['a.md'], 'docs/')
    expect(read('top.md')).toBe('More: [again](docs/a.md)\n')
    expect(changed).toEqual([
      { document: 'top.md', addresses: [{ from: 'a.md', to: 'docs/a.md' }] },
    ])
    expect(unchanged).toEqual([])
  })

  it('tells the documents it could not change', async () => {
    write({ 'top.md': '[a](a.md)\n', 'a.md': '', 'docs/': '' })
    fs.chmodSync(at('top.md'), 0o444)
    const { changed, unchanged } = await moveInto(['a.md'], 'docs/')
    expect(changed).toEqual([])
    expect(unchanged).toEqual(['top.md'])
    expect(read('top.md')).toBe('[a](a.md)\n')
    fs.chmodSync(at('top.md'), 0o644)
  })

  it.runIf(process.platform === 'darwin')(
    'takes names for the same one as the file system does',
    async () => {
      const [composed, decomposed] = ['가나.md'.normalize('NFC'), '가나.md'.normalize('NFD')]
      write({
        'top.md': `[a](${composed}) [b](Images/a.png)\n`,
        [decomposed]: '',
        'images/a.png': '',
        'docs/': '',
      })
      await moveInto([decomposed, 'images/'], 'docs/')
      expect(read('top.md')).toBe(`[a](docs/${composed}) [b](docs/Images/a.png)\n`)
    },
  )
})
