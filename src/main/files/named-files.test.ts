import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { removeTestFolder } from '../test-support'
import { findNamedFile } from './named-files'

let home: string
let folder: string

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-named-files-'))
  folder = path.join(home, 'project')
  fs.mkdirSync(path.join(folder, 'src'), { recursive: true })
})

afterEach(() => removeTestFolder(home))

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
