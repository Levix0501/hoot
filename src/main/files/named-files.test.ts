import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { removeTestFolder } from '../test-support'
import { findNamedFile, previewFile } from './named-files'

let home: string
let folder: string

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-named-files-'))
  folder = path.join(home, 'project')
  fs.mkdirSync(path.join(folder, 'src'), { recursive: true })
})

afterEach(() => removeTestFolder(home))

/** Writes a file of the folder, and gives its full path. */
function written(name: string, content: string | Uint8Array): string {
  const file = path.join(folder, name)
  fs.writeFileSync(file, content)
  return file
}

const numbered = (count: number) => Array.from({ length: count }, (_, index) => `line ${index + 1}`)

describe('findNamedFile', () => {
  it('finds a file from the folder, from the home folder and by its full path', async () => {
    const file = path.join(folder, 'src', 'app.ts')
    fs.writeFileSync(file, '')
    const notes = path.join(home, 'My Notes.md')
    fs.writeFileSync(notes, '')
    expect(await findNamedFile('src/app.ts', folder, home)).toBe(file)
    expect(await findNamedFile('./src/app.ts', folder, home)).toBe(file)
    expect(await findNamedFile('../My Notes.md', folder, home)).toBe(notes)
    expect(await findNamedFile('~/My Notes.md', folder, home)).toBe(notes)
    expect(await findNamedFile(file, folder, home)).toBe(file)
  })

  it('finds no folder, nothing that is not there, and nothing that can be no name', async () => {
    for (const name of ['src', 'src/gone.ts', '~', 'a\0b']) {
      expect(await findNamedFile(name, folder, home)).toBeNull()
    }
  })
})

describe('previewFile', () => {
  it('has a short file as it is, without the end of its last line', async () => {
    expect(await previewFile(written('a.txt', 'one\r\n\r\nthree\r\n'), null)).toEqual({
      text: 'one\n\nthree',
      from: 1,
    })
    expect(await previewFile(written('empty.txt', ''), 5)).toEqual({ text: '', from: 1 })
  })

  it('has the start of a long one, or what is around a line of it', async () => {
    const file = written('long.txt', numbered(1_000).join('\n'))
    expect(await previewFile(file, null)).toEqual({ text: numbered(400).join('\n'), from: 1 })
    expect(await previewFile(file, 150)).toEqual({ text: numbered(400).join('\n'), from: 1 })
    expect(await previewFile(file, 600)).toEqual({
      text: numbered(1_000).slice(399, 799).join('\n'),
      from: 400,
    })
    expect((await previewFile(file, 9_999))?.text.endsWith('line 1000')).toBe(true)
  })

  it('has only so much of long lines', async () => {
    const line = 'x'.repeat(15_000)
    expect(await previewFile(written('wide.txt', [line, line, line].join('\n')), null)).toEqual({
      text: `${line}\n${line}`,
      from: 1,
    })
    expect((await previewFile(written('min.js', 'x'.repeat(90_000)), 1))?.text.length).toBe(40_000)
  })

  it('has none of what is no text, or not there', async () => {
    expect(await previewFile(written('a.bin', new Uint8Array([0, 1, 2])), null)).toBeNull()
    expect(await previewFile(path.join(folder, 'gone.txt'), null)).toBeNull()
    expect(await previewFile(path.join(folder, 'src'), null)).toBeNull()
  })
})
