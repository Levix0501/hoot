import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MAX_OPENED_FILE_BYTES } from '../../shared/files'
import { removeTestFolder } from '../test-support'
import {
  addFileNextTo,
  createEntry,
  entryLocation,
  isWindowsName,
  listFolder,
  readFile,
  renameEntry,
  trashEntries,
  writeTextFile,
} from './folder-files'

describe('folder files', () => {
  let root: string
  let folder: string

  beforeEach(() => {
    root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-folder-files-')))
    folder = path.join(root, 'project')
    fs.mkdirSync(path.join(folder, 'src'), { recursive: true })
  })

  afterEach(async () => {
    await removeTestFolder(root)
  })

  const write = (entry: string, content: string | Buffer) =>
    fs.writeFileSync(path.join(folder, ...entry.split('/')), content)
  const bytesOf = (entry: string) => [...fs.readFileSync(path.join(folder, ...entry.split('/')))]

  describe('entryLocation', () => {
    it('finds the entries of the folder, and the folder itself', () => {
      expect(entryLocation(folder, '')).toBe(folder)
      expect(entryLocation(folder, 'src/')).toBe(path.join(folder, 'src'))
      expect(entryLocation(folder, 'src/index.ts')).toBe(path.join(folder, 'src', 'index.ts'))
    })

    it('names nothing outside the folder', () => {
      for (const entry of ['..', '../x', 'src/../../x', '/etc/passwd', 'src//x', './x', 'a\0b']) {
        expect(entryLocation(folder, entry)).toBeNull()
      }
    })

    it('takes on Windows only the names Windows takes as they are', () => {
      expect(['README.md', '.env', 'a b', 'v1.2'].every(isWindowsName)).toBe(true)
      expect(['a\\b', 'C:x', 'x:stream', '...', '. ', 'notes.', 'notes '].some(isWindowsName)).toBe(
        false,
      )
      if (process.platform !== 'win32') return
      for (const entry of ['...', 'src/. ', 'notes.', 'src\\x', 'C:x']) {
        expect(entryLocation(folder, entry)).toBeNull()
      }
    })
  })

  describe('listFolder', () => {
    it("lists a folder's files and folders, without what the Explorer leaves out", async () => {
      write('README.md', '# Hi')
      write('src/index.ts', '')
      fs.mkdirSync(path.join(folder, '.git'))
      write('.DS_Store', '')
      write('.env', 'A=1')
      const top = await listFolder(folder, '')
      expect(top.kind).toBe('listed')
      if (top.kind !== 'listed') return
      expect(top.entries.toSorted((a, b) => a.name.localeCompare(b.name))).toEqual([
        { name: '.env', directory: false },
        { name: 'README.md', directory: false },
        { name: 'src', directory: true },
      ])
      expect(await listFolder(folder, 'src/')).toEqual({
        kind: 'listed',
        entries: [{ name: 'index.ts', directory: false }],
      })
    })

    it('says when the folder is gone', async () => {
      expect(await listFolder(folder, 'gone/')).toEqual({ kind: 'missing' })
    })

    it('takes only folder paths', async () => {
      write('README.md', '')
      expect((await listFolder(folder, 'README.md')).kind).toBe('error')
      expect((await listFolder(folder, '../')).kind).toBe('error')
    })

    it.skipIf(process.platform === 'win32')(
      'shows a link as what it leads to, without folders outside the folder',
      async () => {
        write('src/index.ts', '')
        fs.mkdirSync(path.join(root, 'outside'))
        fs.symlinkSync(path.join(folder, 'src'), path.join(folder, 'inside-link'))
        fs.symlinkSync(path.join(folder, 'src', 'index.ts'), path.join(folder, 'file-link'))
        fs.symlinkSync(path.join(root, 'outside'), path.join(folder, 'outside-link'))
        fs.symlinkSync(path.join(folder, 'nowhere'), path.join(folder, 'broken-link'))
        const listed = await listFolder(folder, '')
        expect(listed.kind).toBe('listed')
        if (listed.kind !== 'listed') return
        expect(listed.entries.toSorted((a, b) => a.name.localeCompare(b.name))).toEqual([
          { name: 'broken-link', directory: false },
          { name: 'file-link', directory: false },
          { name: 'inside-link', directory: true },
          { name: 'src', directory: true },
        ])
      },
    )
  })

  describe('readFile', () => {
    it("reads a file's text and version", async () => {
      write('src/index.ts', 'export const a = 1\r\n')
      const stats = fs.statSync(path.join(folder, 'src', 'index.ts'))
      expect(await readFile(folder, 'src/index.ts')).toEqual({
        kind: 'text',
        content: 'export const a = 1\r\n',
        version: { mtimeMs: stats.mtimeMs, size: stats.size },
        bom: false,
      })
    })

    it('reads past a byte order mark, and says it was there', async () => {
      write('a.txt', '﻿hello')
      const read = await readFile(folder, 'a.txt')
      expect(read).toMatchObject({ kind: 'text', content: 'hello', bom: true })
    })

    it('does not read binary files, text in other encodings, or folders', async () => {
      write('data.bin', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01]))
      write('latin1.txt', Buffer.from([0x63, 0x61, 0x66, 0xe9]))
      expect(await readFile(folder, 'data.bin')).toEqual({ kind: 'not-text' })
      expect(await readFile(folder, 'latin1.txt')).toEqual({ kind: 'not-text' })
      expect(await readFile(folder, 'src')).toEqual({ kind: 'not-text' })
    })

    it("reads a picture's bytes and version, whatever the case of its extension", async () => {
      const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])
      write('src/Icon.PNG', bytes)
      const stats = fs.statSync(path.join(folder, 'src', 'Icon.PNG'))
      expect(await readFile(folder, 'src/Icon.PNG')).toEqual({
        kind: 'image',
        bytes,
        version: { mtimeMs: stats.mtimeMs, size: stats.size },
      })
      write('photo.jpeg', Buffer.from([0xff, 0xd8, 0xff]))
      expect(await readFile(folder, 'photo.jpeg')).toMatchObject({ kind: 'image' })
    })

    it('reads SVG files, and files named only for an extension, as text', async () => {
      write('logo.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>')
      write('.png', 'not a picture')
      expect(await readFile(folder, 'logo.svg')).toMatchObject({ kind: 'text' })
      expect(await readFile(folder, '.png')).toMatchObject({
        kind: 'text',
        content: 'not a picture',
      })
    })

    it('does not read a picture too large to show', async () => {
      write('big.png', Buffer.alloc(MAX_OPENED_FILE_BYTES + 1))
      expect(await readFile(folder, 'big.png')).toEqual({
        kind: 'too-large',
        size: MAX_OPENED_FILE_BYTES + 1,
      })
    })

    it('does not read a file too large to edit', async () => {
      write('big.txt', Buffer.alloc(MAX_OPENED_FILE_BYTES + 1, 0x61))
      expect(await readFile(folder, 'big.txt')).toEqual({
        kind: 'too-large',
        size: MAX_OPENED_FILE_BYTES + 1,
      })
    })

    it('says when the file is gone', async () => {
      expect(await readFile(folder, 'gone.txt')).toEqual({ kind: 'missing' })
    })
  })

  describe('writeTextFile', () => {
    it('writes over the file it read, and returns its new version', async () => {
      write('a.txt', 'one')
      const read = await readFile(folder, 'a.txt')
      if (read.kind !== 'text') throw new Error('not read')
      const written = await writeTextFile(folder, 'a.txt', 'two!', read.version, false)
      const stats = fs.statSync(path.join(folder, 'a.txt'))
      expect(written).toEqual({
        kind: 'saved',
        version: { mtimeMs: stats.mtimeMs, size: stats.size },
      })
      expect(fs.readFileSync(path.join(folder, 'a.txt'), 'utf8')).toBe('two!')
    })

    it('keeps the byte order mark', async () => {
      write('a.txt', '﻿one')
      const read = await readFile(folder, 'a.txt')
      if (read.kind !== 'text') throw new Error('not read')
      await writeTextFile(folder, 'a.txt', 'two', read.version, read.bom)
      expect(fs.readFileSync(path.join(folder, 'a.txt'), 'utf8')).toBe('﻿two')
    })

    it('leaves a file alone that changed since it was read', async () => {
      write('a.txt', 'one')
      const read = await readFile(folder, 'a.txt')
      if (read.kind !== 'text') throw new Error('not read')
      write('a.txt', 'changed by an agent')
      expect(await writeTextFile(folder, 'a.txt', 'mine', read.version, false)).toEqual({
        kind: 'changed',
      })
      expect(fs.readFileSync(path.join(folder, 'a.txt'), 'utf8')).toBe('changed by an agent')
    })

    it('does not bring back a file that is gone', async () => {
      write('a.txt', 'one')
      const read = await readFile(folder, 'a.txt')
      if (read.kind !== 'text') throw new Error('not read')
      fs.rmSync(path.join(folder, 'a.txt'))
      expect(await writeTextFile(folder, 'a.txt', 'mine', read.version, false)).toEqual({
        kind: 'missing',
      })
      expect(fs.existsSync(path.join(folder, 'a.txt'))).toBe(false)
    })

    it('writes nothing outside the folder', async () => {
      const result = await writeTextFile(folder, '../x.txt', 'x', { mtimeMs: 0, size: 0 }, false)
      expect(result.kind).toBe('error')
      expect(fs.existsSync(path.join(root, 'x.txt'))).toBe(false)
    })
  })

  describe('addFileNextTo', () => {
    const bytes = new Uint8Array([1, 2, 3])

    it("puts the file in the document's folder, under the name it came with", async () => {
      write('src/notes.md', '# Notes')
      expect(await addFileNextTo(folder, 'src/notes.md', 'shot.png', bytes, '')).toEqual({
        kind: 'added',
        file: 'src/shot.png',
      })
      expect(bytesOf('src/shot.png')).toEqual([1, 2, 3])
    })

    it('numbers the name rather than writing over another file', async () => {
      write('notes.md', '# Notes')
      write('image.png', 'mine')
      write('image-1.png', 'mine too')
      expect(await addFileNextTo(folder, 'notes.md', 'image.png', bytes, '')).toEqual({
        kind: 'added',
        file: 'image-2.png',
      })
      expect(fs.readFileSync(path.join(folder, 'image.png'), 'utf8')).toBe('mine')
      expect(await addFileNextTo(folder, 'notes.md', 'README', bytes, '')).toEqual({
        kind: 'added',
        file: 'README',
      })
      write('README', 'taken')
      expect(await addFileNextTo(folder, 'notes.md', 'README', bytes, '')).toEqual({
        kind: 'added',
        file: 'README-1',
      })
    })

    it('keeps only what a file name can hold', async () => {
      write('notes.md', '# Notes')
      expect(await addFileNextTo(folder, 'notes.md', '../a:b?.png', bytes, '')).toEqual({
        kind: 'added',
        file: 'ab.png',
      })
      for (const name of ['', '..', 'dir/', ' . ']) {
        const added = await addFileNextTo(folder, 'notes.md', name, bytes, '')
        expect(added.kind === 'added' && /^image(?:-\d+)?\.png$/.test(added.file)).toBe(true)
      }
    })

    it('does not copy a dropped file that is already in the folder', async () => {
      write('notes.md', '# Notes')
      write('src/logo.png', 'logo')
      const source = path.join(folder, 'src', 'logo.png')
      expect(await addFileNextTo(folder, 'notes.md', 'logo.png', bytes, source)).toEqual({
        kind: 'added',
        file: 'src/logo.png',
      })
      expect(fs.existsSync(path.join(folder, 'logo.png'))).toBe(false)
      const outside = path.join(root, 'elsewhere.png')
      fs.writeFileSync(outside, 'elsewhere')
      expect(await addFileNextTo(folder, 'notes.md', 'elsewhere.png', bytes, outside)).toEqual({
        kind: 'added',
        file: 'elsewhere.png',
      })
      expect(bytesOf('elsewhere.png')).toEqual([1, 2, 3])
    })

    it('adds nothing next to what is not a file of the folder', async () => {
      for (const document of ['', 'src/', '../x.md']) {
        expect((await addFileNextTo(folder, document, 'a.png', bytes, '')).kind).toBe('error')
      }
      expect(fs.existsSync(path.join(root, 'a.png'))).toBe(false)
    })
  })

  describe('createEntry', () => {
    it('creates an empty file, or an empty folder for a folder path', async () => {
      expect(await createEntry(folder, 'src/new.ts')).toEqual({ kind: 'created' })
      expect(bytesOf('src/new.ts')).toEqual([])
      expect(await createEntry(folder, 'docs/')).toEqual({ kind: 'created' })
      expect(fs.readdirSync(path.join(folder, 'docs'))).toEqual([])
    })

    it('writes over nothing that has the name already', async () => {
      write('a.ts', 'kept')
      expect(await createEntry(folder, 'a.ts')).toEqual({ kind: 'exists' })
      expect(await createEntry(folder, 'a.ts/')).toEqual({ kind: 'exists' })
      expect(await createEntry(folder, 'src')).toEqual({ kind: 'exists' })
      expect(await createEntry(folder, 'src/')).toEqual({ kind: 'exists' })
      expect(fs.readFileSync(path.join(folder, 'a.ts'), 'utf8')).toBe('kept')
    })

    it('creates nothing outside the folder, nor the folder itself, nor in a folder that is gone', async () => {
      for (const entry of ['', '../x.ts', 'src/../../x/']) {
        expect((await createEntry(folder, entry)).kind).toBe('error')
      }
      expect((await createEntry(folder, 'gone/x.ts')).kind).toBe('error')
      expect(fs.existsSync(path.join(root, 'x.ts'))).toBe(false)
      expect(fs.existsSync(path.join(folder, 'gone'))).toBe(false)
    })
  })

  describe('renameEntry', () => {
    it('renames a file, and a folder with what it holds', async () => {
      write('a.ts', 'a')
      write('src/index.ts', 'index')
      expect(await renameEntry(folder, 'a.ts', 'b.ts')).toEqual({ kind: 'renamed' })
      expect(fs.readFileSync(path.join(folder, 'b.ts'), 'utf8')).toBe('a')
      expect(fs.existsSync(path.join(folder, 'a.ts'))).toBe(false)
      expect(await renameEntry(folder, 'src/', 'lib/')).toEqual({ kind: 'renamed' })
      expect(fs.readFileSync(path.join(folder, 'lib', 'index.ts'), 'utf8')).toBe('index')
      expect(fs.existsSync(path.join(folder, 'src'))).toBe(false)
    })

    it('renames nothing over another entry', async () => {
      write('a.ts', 'a')
      write('b.ts', 'b')
      fs.mkdirSync(path.join(folder, 'lib'))
      expect(await renameEntry(folder, 'a.ts', 'b.ts')).toEqual({ kind: 'exists' })
      expect(await renameEntry(folder, 'src/', 'lib/')).toEqual({ kind: 'exists' })
      expect(fs.readFileSync(path.join(folder, 'a.ts'), 'utf8')).toBe('a')
      expect(fs.readFileSync(path.join(folder, 'b.ts'), 'utf8')).toBe('b')
      expect(fs.existsSync(path.join(folder, 'src'))).toBe(true)
    })

    it('gives an entry its own name in another case', async () => {
      write('readme.md', 'hi')
      expect(await renameEntry(folder, 'readme.md', 'README.md')).toEqual({ kind: 'renamed' })
      expect(fs.readdirSync(folder).toSorted()).toEqual(['README.md', 'src'])
      expect(await renameEntry(folder, 'src/', 'Src/')).toEqual({ kind: 'renamed' })
      expect(fs.readdirSync(folder).toSorted()).toEqual(['README.md', 'Src'])
    })

    it('says when the entry is gone', async () => {
      expect(await renameEntry(folder, 'gone.ts', 'b.ts')).toEqual({ kind: 'missing' })
    })

    it('keeps a folder out of itself, and files and folders apart', async () => {
      write('a.ts', '')
      for (const [from, to] of [
        ['src/', 'src/deep/'],
        ['a.ts', 'a/'],
        ['src/', 'lib'],
        ['', 'x/'],
        ['a.ts', '../a.ts'],
      ] as const) {
        expect((await renameEntry(folder, from, to)).kind).toBe('error')
      }
      expect(fs.readdirSync(folder).toSorted()).toEqual(['a.ts', 'src'])
    })
  })

  describe('trashEntries', () => {
    const trashed: string[] = []
    const trash = async (location: string) => {
      trashed.push(location)
      await fs.promises.rm(location, { recursive: true })
    }

    beforeEach(() => {
      trashed.length = 0
    })

    it('moves the entries to the Trash, one after another', async () => {
      write('a.ts', '')
      write('src/index.ts', '')
      expect(await trashEntries(folder, ['a.ts', 'src/'], trash)).toEqual({
        kind: 'trashed',
        failed: [],
      })
      expect(trashed).toEqual([path.join(folder, 'a.ts'), path.join(folder, 'src')])
      expect(fs.readdirSync(folder)).toEqual([])
    })

    it('leaves out what is gone already', async () => {
      write('src/index.ts', '')
      expect(await trashEntries(folder, ['src/', 'src/index.ts', 'gone.ts'], trash)).toEqual({
        kind: 'trashed',
        failed: [],
      })
      expect(trashed).toEqual([path.join(folder, 'src')])
    })

    it('says which entries did not go, and why', async () => {
      write('a.ts', '')
      write('b.ts', '')
      const refusing = async (location: string) => {
        if (location === path.join(folder, 'a.ts')) throw new Error('Not today.')
        await trash(location)
      }
      expect(await trashEntries(folder, ['a.ts', 'b.ts', '', '../x'], refusing)).toEqual({
        kind: 'trashed',
        failed: [
          { entry: 'a.ts', message: 'Not today.' },
          { entry: '', message: '"" is not in the folder.' },
          { entry: '../x', message: '"../x" is not in the folder.' },
        ],
      })
      expect(fs.readdirSync(folder).toSorted()).toEqual(['a.ts', 'src'])
    })
  })
})
