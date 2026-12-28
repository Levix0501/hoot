import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { removeTestFolder } from '../test-support'
import { findFile, namedPaths, typedFileAddress } from './find-file'

/** The paths a text names on macOS. */
const named = (text: string) => namedPaths(text, path.posix)

describe('namedPaths', () => {
  it('takes a path as it is, without a line and a column after it', () => {
    expect(named(' src/app.ts\n')).toEqual(['src/app.ts'])
    expect(named('src/app.ts:12:3')).toEqual(['src/app.ts:12:3', 'src/app.ts'])
    expect(named('src/app.ts:12')).toEqual(['src/app.ts:12', 'src/app.ts'])
    expect(named('/tmp/a.md\n/tmp/b.md')).toEqual(['/tmp/a.md'])
  })

  it('takes one in quotes, one a shell takes, and the address of a file', () => {
    expect(named("'/tmp/My Notes.md'")).toEqual(['/tmp/My Notes.md'])
    expect(named('"src/a.ts:3"')).toEqual(['src/a.ts:3', 'src/a.ts'])
    expect(named(String.raw`/tmp/My\ Notes\ \(1\).md`)).toEqual([
      String.raw`/tmp/My\ Notes\ \(1\).md`,
      '/tmp/My Notes (1).md',
    ])
    expect(named('file:///tmp/My%20Notes.md')[0]).toBe('/tmp/My Notes.md')
  })

  it('takes Windows paths, whose backslashes separate folders', () => {
    expect(namedPaths(String.raw`"C:\My Notes\a.md"`, path.win32)).toEqual([
      String.raw`C:\My Notes\a.md`,
    ])
    expect(namedPaths(String.raw`src\app.ts:12`, path.win32)).toEqual([
      String.raw`src\app.ts:12`,
      String.raw`src\app.ts`,
    ])
    expect(namedPaths('file:///C:/notes/a.md', path.win32)[0]).toBe(String.raw`C:\notes\a.md`)
  })
})

/** A full path, as the panel names a file outside its folder. */
const outside = (file: string) => file.split(path.sep).join('/')

describe('findFile', () => {
  let root: string
  let folder: string
  let home: string

  const write = (...parts: string[]) => {
    const file = path.join(root, ...parts)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, '')
    return file
  }
  beforeEach(() => {
    root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-find-file-')))
    folder = path.join(root, 'project')
    home = path.join(root, 'home')
    fs.mkdirSync(folder)
    fs.mkdirSync(home)
  })

  afterEach(async () => {
    await removeTestFolder(root)
  })

  it('finds a file in the folder by its path from there, or its full one', async () => {
    const file = write('project', 'src', 'app.ts')
    const found = { path: 'src/app.ts', folder: 'src' }
    expect(await findFile(folder, 'src/app.ts', home)).toEqual(found)
    expect(await findFile(folder, './src/app.ts:12:3', home)).toEqual(found)
    expect(await findFile(folder, `${file}\n`, home)).toEqual(found)
    expect(await findFile(folder, pathToFileURL(file).href, home)).toEqual(found)
    write('project', 'My Notes.md')
    expect(await findFile(folder, "'My Notes.md'", home)).toEqual({
      path: 'My Notes.md',
      folder: '',
    })
  })

  it('finds one elsewhere by its full path, or that from the home folder', async () => {
    const notes = write('elsewhere', 'notes.md')
    expect(await findFile(folder, notes, home)).toEqual({
      path: outside(notes),
      folder: path.dirname(notes),
    })
    const todo = write('home', 'Documents', 'todo.md')
    const found = { path: outside(todo), folder: path.join('~', 'Documents') }
    expect(await findFile(folder, '~/Documents/todo.md', home)).toEqual(found)
    expect(await findFile(folder, '../home/Documents/todo.md', home)).toEqual(found)
  })

  it('finds one without a folder by its full path, or that from the home folder', async () => {
    const notes = write('elsewhere', 'notes.md')
    write('home', 'todo.md')
    expect(await findFile(null, notes, home)).toEqual({
      path: outside(notes),
      folder: path.dirname(notes),
    })
    expect((await findFile(null, '~/todo.md', home))?.folder).toBe('~')
    expect(await findFile(null, 'todo.md', home)).toBeNull()
  })

  // Windows names no file so.
  it.skipIf(process.platform === 'win32')(
    'finds a file whose own name ends like a line, before one with the line left out',
    async () => {
      write('project', 'app.ts')
      write('project', 'app.ts:12')
      expect((await findFile(folder, 'app.ts:12', home))?.path).toBe('app.ts:12')
      expect((await findFile(folder, 'app.ts:13', home))?.path).toBe('app.ts')
    },
  )

  it('finds no folder, and nothing for what names no file', async () => {
    write('project', 'src', 'app.ts')
    for (const text of [
      'src',
      'src/',
      '.',
      '..',
      'app.ts',
      '~someone/a.md',
      'a\0b',
      'file://x/y',
    ]) {
      expect(await findFile(folder, text, home)).toBeNull()
    }
  })

  it('takes a link in the folder to a file elsewhere for an entry of the folder', async () => {
    const notes = write('elsewhere', 'notes.md')
    fs.symlinkSync(notes, path.join(folder, 'notes.md'))
    expect(await findFile(folder, 'notes.md', home)).toEqual({ path: 'notes.md', folder: '' })
  })
})

describe('typedFileAddress', () => {
  let home: string

  const write = (name: string) => {
    const file = path.join(home, name)
    fs.writeFileSync(file, '')
    return file
  }
  beforeEach(() => {
    home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-typed-file-')))
  })
  afterEach(async () => {
    await removeTestFolder(home)
  })

  it('gives the address of a file by its full path, or its path from the home folder', async () => {
    const file = write('100% 报告 #1.html')
    const address = pathToFileURL(file).href
    expect(address).toMatch(/\/100%25%20%E6%8A%A5%E5%91%8A%20%231\.html$/)
    for (const text of [file, ` ${file}\n`, `"${file}"`, '~/100% 报告 #1.html']) {
      expect(await typedFileAddress(text, home)).toBe(address)
    }
  })

  it('takes the first of the files a text may name that is there', async () => {
    const file = write('a.html')
    expect(await typedFileAddress(`${file}:12`, home)).toBe(pathToFileURL(file).href)
    expect(await typedFileAddress(path.join(home, 'none.html'), home)).toBe(
      pathToFileURL(path.join(home, 'none.html')).href,
    )
  })

  it('keeps an address as it is, with what comes after the path', async () => {
    expect(await typedFileAddress(' file:///tmp/a b.html?tab=1#top ', home)).toBe(
      'file:///tmp/a%20b.html?tab=1#top',
    )
  })

  it('takes no other text', async () => {
    write('a.html')
    for (const text of ['', '  ', 'a.html', './a.html', '~', 'two words', '~other/a.html']) {
      expect(await typedFileAddress(text, home)).toBeNull()
    }
  })
})
