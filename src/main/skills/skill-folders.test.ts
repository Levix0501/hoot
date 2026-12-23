import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { SkillFolder } from '../../shared/skills'
import { removeTestFolder } from '../test-support'
import {
  addToFolder,
  foldersApart,
  refreshCopy,
  removeFromFolder,
  trashSkill,
} from './skill-folders'

function write(folder: string, text = 'one'): void {
  fs.mkdirSync(folder, { recursive: true })
  fs.writeFileSync(path.join(folder, 'SKILL.md'), text)
}

function link(folder: string, entry: string): void {
  fs.symlinkSync(folder, entry, 'junction')
}

/** Where agents find a skill of a folder, as it is listed; `null` where they do not. */
function listed(folder: string): string | null {
  return fs.existsSync(path.join(folder, 'SKILL.md')) ? folder : null
}

const text = (folder: string) => fs.readFileSync(path.join(folder, 'SKILL.md'), 'utf8')

describe('skill-folders', () => {
  let home: string
  let folders: Record<SkillFolder, string>
  /** Where the skill is in each folder, whether it is there or not. */
  let at: Record<SkillFolder, string>
  let trashed: string[]

  beforeEach(() => {
    home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-skill-folders-')))
    folders = {
      claude: path.join(home, '.claude', 'skills'),
      shared: path.join(home, '.agents', 'skills'),
    }
    at = { claude: path.join(folders.claude, 'one'), shared: path.join(folders.shared, 'one') }
    trashed = []
    for (const folder of Object.values(folders)) fs.mkdirSync(folder, { recursive: true })
  })

  afterEach(async () => {
    await removeTestFolder(home)
  })

  const trash = async (folder: string) => {
    trashed.push(text(folder))
    fs.rmSync(folder, { recursive: true })
  }

  /** What is at a path: a folder, what a link leads to, or nothing. */
  const entryAt = (entry: string): string | null => {
    const stats = fs.lstatSync(entry, { throwIfNoEntry: false })
    if (stats === undefined) return null
    if (!stats.isSymbolicLink()) return 'folder'
    return `-> ${path.relative(home, fs.realpathSync(entry)).replaceAll('\\', '/')}`
  }

  const there = () => ({ claude: entryAt(at.claude), shared: entryAt(at.shared) })

  /** The skill as it is listed. */
  const skill = () => ({ paths: { claude: listed(at.claude), shared: listed(at.shared) } })

  const add = (folder: SkillFolder) => addToFolder(skill(), folder, folders)
  const remove = (folder: SkillFolder) => removeFromFolder(skill(), folder, trash)

  it('links a skill of the shared folder in that of Claude Code, and removes the link', async () => {
    write(at.shared)
    await add('claude')
    expect(there()).toEqual({ claude: '-> .agents/skills/one', shared: 'folder' })
    await remove('claude')
    expect(there()).toEqual({ claude: null, shared: 'folder' })
  })

  it.skipIf(process.platform === 'win32')('links as the skills program does', async () => {
    write(at.shared)
    await add('claude')
    expect(fs.readlinkSync(at.claude)).toBe('../../.agents/skills/one')
  })

  it('moves a skill of Claude Code to the shared folder, with a link, and back', async () => {
    write(at.claude)
    await add('shared')
    expect(there()).toEqual({ claude: '-> .agents/skills/one', shared: 'folder' })
    await remove('shared')
    expect(there()).toEqual({ claude: 'folder', shared: null })
    expect(trashed).toEqual([])
  })

  it('makes the folder where there is none yet', async () => {
    fs.rmSync(folders.claude, { recursive: true })
    write(at.shared)
    await add('claude')
    expect(there()).toEqual({ claude: '-> .agents/skills/one', shared: 'folder' })
  })

  it('links from a folder that is itself behind a link', async () => {
    fs.rmSync(path.join(home, '.claude'), { recursive: true })
    fs.mkdirSync(path.join(home, 'dotfiles', 'mine', 'claude', 'skills'), { recursive: true })
    link(path.join(home, 'dotfiles', 'mine', 'claude'), path.join(home, '.claude'))
    write(at.shared)
    await add('claude')
    expect(there()).toEqual({ claude: '-> .agents/skills/one', shared: 'folder' })
  })

  it.each(['claude', 'shared'] as const)(
    'leaves a folder elsewhere where it is, and links to it: from the folder other than %s',
    async (folder) => {
      const other = folder === 'claude' ? 'shared' : 'claude'
      write(path.join(home, 'dev', 'one'))
      link(path.join(home, 'dev', 'one'), at[other])
      await add(folder)
      expect(there()).toEqual({ claude: '-> dev/one', shared: '-> dev/one' })
      await remove(other)
      expect(there()).toEqual({ [folder]: '-> dev/one', [other]: null })
      expect(trashed).toEqual([])
    },
  )

  it('keeps a skill whose link leads through the one removed', async () => {
    write(path.join(home, 'dev', 'one'))
    link(path.join(home, 'dev', 'one'), at.shared)
    link(at.shared, at.claude)
    await remove('shared')
    expect(there()).toEqual({ claude: '-> dev/one', shared: null })
  })

  it.each(['claude', 'shared'] as const)(
    'moves the copy in %s to the trash where each folder has its own',
    async (folder) => {
      write(at.claude, 'claude')
      write(at.shared, 'shared')
      await remove(folder)
      expect(there()).toEqual({ claude: 'folder', shared: 'folder', [folder]: null })
      expect(trashed).toEqual([folder])
    },
  )

  it('replaces a link that leads nowhere, and nothing else', async () => {
    write(at.shared)
    link(path.join(home, 'gone'), at.claude)
    await add('claude')
    expect(there()).toEqual({ claude: '-> .agents/skills/one', shared: 'folder' })

    fs.unlinkSync(at.claude)
    fs.mkdirSync(at.claude)
    await expect(add('claude')).rejects.toThrow(`Something else is at ${at.claude}.`)
    expect(there()).toEqual({ claude: 'folder', shared: 'folder' })
  })

  it('does nothing for a skill that is in the folder already, or in no other', async () => {
    write(at.shared)
    await add('shared')
    await remove('shared')
    await remove('claude')
    expect(there()).toEqual({ claude: null, shared: 'folder' })
  })

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'keeps the link to a folder that cannot be moved',
    async () => {
      write(at.shared)
      link(at.shared, at.claude)
      fs.chmodSync(folders.shared, 0o500)
      await expect(remove('shared')).rejects.toThrow('EACCES')
      fs.chmodSync(folders.shared, 0o700)
      expect(there()).toEqual({ claude: '-> .agents/skills/one', shared: 'folder' })
    },
  )

  describe('refreshCopy', () => {
    it("puts the shared folder's in the place of Claude Code's own", async () => {
      write(at.shared, 'new')
      write(at.claude, 'old')
      fs.writeFileSync(path.join(at.claude, 'gone.md'), 'old')
      await refreshCopy(skill())
      expect(there()).toEqual({ claude: 'folder', shared: 'folder' })
      expect(text(at.claude)).toBe('new')
      expect(fs.readdirSync(at.claude)).toEqual(['SKILL.md'])
      expect(fs.readdirSync(folders.claude)).toEqual(['one'])
    })

    it('leaves links as they are, and what only one of the folders has', async () => {
      write(at.shared)
      link(at.shared, at.claude)
      await refreshCopy(skill())
      expect(there()).toEqual({ claude: '-> .agents/skills/one', shared: 'folder' })

      // To a folder elsewhere, which is the user's.
      fs.unlinkSync(at.claude)
      write(path.join(home, 'dev', 'one'), 'mine')
      link(path.join(home, 'dev', 'one'), at.claude)
      await refreshCopy(skill())
      expect(text(at.claude)).toBe('mine')

      fs.unlinkSync(at.claude)
      await refreshCopy(skill())
      expect(there()).toEqual({ claude: null, shared: 'folder' })
    })
  })

  describe('trashSkill', () => {
    it('moves the folder to the trash and removes the link to it', async () => {
      write(at.shared)
      link(at.shared, at.claude)
      await trashSkill(skill(), trash)
      expect(there()).toEqual({ claude: null, shared: null })
      expect(trashed).toEqual(['one'])
    })

    it('moves both copies to the trash', async () => {
      write(at.claude, 'claude')
      write(at.shared, 'shared')
      await trashSkill(skill(), trash)
      expect(there()).toEqual({ claude: null, shared: null })
      expect(trashed).toEqual(['shared', 'claude'])
    })

    it('leaves a folder elsewhere alone', async () => {
      write(path.join(home, 'dev', 'one'))
      link(path.join(home, 'dev', 'one'), at.claude)
      await trashSkill(skill(), trash)
      expect(there()).toEqual({ claude: null, shared: null })
      expect(trashed).toEqual([])
      expect(entryAt(path.join(home, 'dev', 'one'))).toBe('folder')
    })

    it('leaves everything as it was where the trash takes nothing', async () => {
      write(at.shared)
      link(at.shared, at.claude)
      await expect(
        trashSkill(skill(), () => Promise.reject(new Error('The trash is full.'))),
      ).rejects.toThrow('The trash is full.')
      expect(there()).toEqual({ claude: '-> .agents/skills/one', shared: 'folder' })
    })
  })

  describe('where one folder is a link to the other', () => {
    beforeEach(() => {
      fs.rmSync(folders.claude, { recursive: true })
      link(folders.shared, folders.claude)
      write(at.shared)
    })

    it('tells', async () => {
      expect(await foldersApart(folders)).toBe(false)
      fs.unlinkSync(folders.claude)
      expect(await foldersApart(folders)).toBe(true)
      fs.mkdirSync(folders.claude)
      expect(await foldersApart(folders)).toBe(true)
    })

    it('moves the one folder there is to the trash once', async () => {
      await trashSkill(skill(), trash)
      expect(trashed).toEqual(['one'])
      expect(there()).toEqual({ claude: null, shared: null })
    })
  })
})
