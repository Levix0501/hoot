import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { removeTestFolder } from '../test-support'
import { OutsideFiles } from './outside-files'

const refused = { kind: 'error', message: 'This file was not opened in Hoot.' }

describe('OutsideFiles', () => {
  let root: string
  let files: OutsideFiles

  /** Writes a file, and gives its path as the window names it. */
  const write = (content: string | Buffer, ...parts: string[]) => {
    const file = path.join(root, ...parts)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, content)
    return file.split(path.sep).join('/')
  }

  beforeEach(() => {
    root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-outside-')))
    files = new OutsideFiles()
  })

  afterEach(async () => {
    await removeTestFolder(root)
  })

  it('reads and writes the files the user opened, and no others', async () => {
    const notes = write('one', 'notes.txt')
    const other = write('secret', 'other.txt')
    expect(await files.readFile(notes)).toEqual(refused)
    files.open(notes)
    const read = await files.readFile(notes)
    expect(read).toMatchObject({ kind: 'text', content: 'one' })
    if (read.kind !== 'text') return
    expect(await files.writeFile(notes, 'two', read.version, false)).toMatchObject({
      kind: 'saved',
    })
    expect(fs.readFileSync(path.join(root, 'notes.txt'), 'utf8')).toBe('two')

    expect(await files.readFile(other)).toEqual(refused)
    expect(await files.writeFile(other, 'x', read.version, false)).toEqual(refused)
    expect(await files.readFile(`${path.dirname(notes)}/./other.txt`)).toEqual(refused)
    expect(files.location(other)).toBeNull()
    expect(files.location(notes)).toBe(path.join(root, 'notes.txt'))
  })

  it('reads the pictures a Markdown file it opened shows, from the folder it is in', async () => {
    const document = write('![](images/a.png)', 'notes', 'plan.md')
    const picture = write(Buffer.from([1, 2, 3]), 'notes', 'images', 'a.png')
    const text = write('secret', 'notes', 'other.txt')
    const above = write(Buffer.from([1]), 'above.png')
    expect(await files.readFile(picture)).toEqual(refused)
    files.open(document)
    expect(await files.readFile(picture)).toMatchObject({
      kind: 'image',
      bytes: Buffer.from([1, 2, 3]),
    })
    for (const other of [text, above]) expect(await files.readFile(other)).toEqual(refused)
    expect(await files.writeFile(picture, 'x', { mtimeMs: 1, size: 3 }, false)).toEqual(refused)
  })

  it('reads the pictures of a file it opened with its project from all of that folder', async () => {
    const document = write('![](../images/a.png)', 'project', 'docs', 'plan.md')
    const picture = write(Buffer.from([1, 2, 3]), 'project', 'images', 'a.png')
    const text = write('secret', 'project', 'other.txt')
    const above = write(Buffer.from([1]), 'above.png')
    const project = document.replace('docs/plan.md', '')
    files.open(document)
    expect(await files.readFile(document)).toMatchObject({ kind: 'text', top: `${project}docs/` })
    expect(await files.readFile(picture)).toEqual(refused)
    files.open(document, path.join(root, 'project'))
    expect(await files.readFile(document)).toMatchObject({ kind: 'text', top: project })
    expect(await files.readFile(picture)).toMatchObject({ kind: 'image' })
    for (const other of [text, above]) expect(await files.readFile(other)).toEqual(refused)
  })

  it('puts a picture next to a document it opened', async () => {
    const document = write('', 'notes', 'plan.md')
    const bytes = new Uint8Array([1, 2, 3])
    expect(await files.addFile(document, 'a.png', bytes, '')).toEqual(refused)
    files.open(document)
    const added = await files.addFile(document, 'a.png', bytes, '')
    expect(added).toEqual({ kind: 'added', file: document.replace('plan.md', 'a.png') })
    expect(new Uint8Array(fs.readFileSync(path.join(root, 'notes', 'a.png')))).toEqual(bytes)
  })

  it('says where what the panel follows is', () => {
    const notes = write('', 'elsewhere', 'notes.txt')
    const folder = path.join(root, 'project')
    expect(files.locate(folder, 'src/a.ts')).toBe(path.join(folder, 'src', 'a.ts'))
    expect(files.locate(folder, '../a.ts')).toBeNull()
    expect(files.locate(folder, notes)).toBeNull()
    files.open(notes)
    expect(files.locate(folder, notes)).toBe(path.join(root, 'elsewhere', 'notes.txt'))
  })
})
