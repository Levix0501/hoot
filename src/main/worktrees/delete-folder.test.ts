import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { removeTestFolder } from '../test-support'
import {
  DELETING_PREFIX,
  deleteFolder,
  foldersMovedAside,
  moveAside,
  moveBack,
} from './delete-folder'

describe('delete-folder', () => {
  let root: string

  beforeEach(() => {
    root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-delete-folder-')))
  })

  afterEach(async () => {
    await removeTestFolder(root)
  })

  it('moves a folder aside, whole, under a name of its own next to it, and back', async () => {
    const folder = path.join(root, 'feat-x')
    fs.mkdirSync(path.join(folder, 'src'), { recursive: true })
    fs.writeFileSync(path.join(folder, 'src', 'a.txt'), 'a\n')
    fs.mkdirSync(path.join(root, 'feat-y'))

    const moved = await moveAside(folder)
    if (!moved.ok) throw new Error(moved.message)
    expect(path.dirname(moved.folder)).toBe(root)
    expect(path.basename(moved.folder)).toMatch(/^\.hoot-deleting-[0-9a-f]{12}$/)
    expect(fs.existsSync(folder)).toBe(false)
    expect(fs.readFileSync(path.join(moved.folder, 'src', 'a.txt'), 'utf8')).toBe('a\n')
    expect(await foldersMovedAside(root)).toEqual([moved.folder])

    expect(await moveBack(moved.folder, folder)).toBeNull()
    expect(fs.readFileSync(path.join(folder, 'src', 'a.txt'), 'utf8')).toBe('a\n')
    expect(await foldersMovedAside(root)).toEqual([])
    expect(await foldersMovedAside(path.join(root, 'missing'))).toEqual([])
  })

  it('says why a folder could not be moved aside', async () => {
    expect(await moveAside(path.join(root, 'missing'))).toEqual({
      ok: false,
      message: expect.stringContaining('ENOENT'),
    })
  })

  it('deletes a folder and everything in it, without following links', async () => {
    const outside = path.join(root, 'outside')
    fs.mkdirSync(outside)
    fs.writeFileSync(path.join(outside, 'kept.txt'), 'kept\n')
    const folder = path.join(root, `${DELETING_PREFIX}0123456789ab`)
    fs.mkdirSync(path.join(folder, 'node_modules', '.pnpm', 'x'), { recursive: true })
    fs.writeFileSync(path.join(folder, 'node_modules', '.pnpm', 'x', 'index.js'), '\n')
    // A junction on Windows, as pnpm links packages there.
    fs.symlinkSync(outside, path.join(folder, 'node_modules', 'linked'), 'junction')
    fs.writeFileSync(path.join(folder, 'default_app.asar'), 'not an archive')

    expect(await deleteFolder(folder)).toBeNull()
    expect(fs.existsSync(folder)).toBe(false)
    expect(fs.readFileSync(path.join(outside, 'kept.txt'), 'utf8')).toBe('kept\n')
    // One that is gone already is deleted.
    expect(await deleteFolder(folder)).toBeNull()
  })

  it.runIf(process.platform === 'darwin')(
    'says which file it could not delete, within seconds, however deep it is',
    async () => {
      const folder = path.join(root, 'stuck')
      const deep = path.join(folder, 'a', 'b', 'c', 'd', 'e', 'f')
      fs.mkdirSync(deep, { recursive: true })
      const locked = path.join(deep, 'locked.txt')
      fs.writeFileSync(locked, 'x\n')
      execFileSync('chflags', ['uchg', locked])
      try {
        const started = performance.now()
        expect(await deleteFolder(folder)).toContain('locked.txt')
        expect(performance.now() - started).toBeLessThan(10_000)
      } finally {
        execFileSync('chflags', ['nouchg', locked])
      }
    },
    20_000,
  )
})
