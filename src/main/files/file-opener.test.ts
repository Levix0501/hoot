import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PanelFolder } from '../../shared/files'
import type { FileOpenRequest } from '../../shared/ipc'
import { removeTestFolder } from '../test-support'
import { FileOpener, FileOpenRequests } from './file-opener'

/** Writes a file, and the folders it is in; gives its path. */
function write(file: string): string {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, '# Notes\n')
  return file
}

/** A full path as the window names a file outside the folder it shows. */
const outside = (file: string) => file.split(path.sep).join('/')

/** A request to open a file of a project's folder. */
function request(entry: string): FileOpenRequest {
  return { folder: { projectRoot: '/work/app', worktreePath: null }, entry }
}

describe('FileOpener', () => {
  let root: string
  let project: PanelFolder
  let worktree: PanelFolder
  let folders: PanelFolder[]
  let opened: FileOpenRequest[]
  let opener: FileOpener

  beforeEach(() => {
    root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-file-opener-')))
    project = { projectRoot: path.join(root, 'app'), worktreePath: null }
    worktree = { projectRoot: project.projectRoot, worktreePath: path.join(root, 'app-fix') }
    fs.mkdirSync(project.projectRoot)
    fs.mkdirSync(worktree.worktreePath!)
    folders = [project, worktree]
    opened = []
    opener = new FileOpener({
      folders: async () => folders,
      openInWindow: (asked) => opened.push(asked),
    })
  })

  afterEach(async () => {
    await removeTestFolder(root)
  })

  it("opens a file of a project's folder or a worktree by its path from there", async () => {
    await opener.open(write(path.join(project.projectRoot, 'docs', 'plan.md')))
    await opener.open(write(path.join(worktree.worktreePath!, 'README.md')))
    expect(opened).toEqual([
      { folder: project, entry: 'docs/plan.md' },
      { folder: worktree, entry: 'README.md' },
    ])
  })

  it('opens a file in no project by its full path', async () => {
    const file = write(path.join(root, 'loose', 'notes.markdown'))
    await opener.open(file)
    expect(opened).toEqual([{ folder: null, entry: outside(file) }])
  })

  it('opens nothing for a path that names no Markdown file, or one that is not full', async () => {
    fs.mkdirSync(path.join(root, 'folder.md'))
    await opener.open(path.join(root, 'folder.md'))
    await opener.open(path.join(root, 'missing.md'))
    await opener.open(write(path.join(project.projectRoot, 'src', 'a.ts')))
    await opener.open(write(path.join(root, 'loose', 'a.pdf')))
    await opener.open('relative.md')
    expect(opened).toEqual([])
  })

  it.skipIf(process.platform === 'win32')(
    'knows a file by where it is on disk, also through a symbolic link',
    async () => {
      const notes = write(path.join(root, 'loose', 'notes.md'))
      fs.symlinkSync(notes, path.join(root, 'to-notes.md'))
      await opener.open(path.join(root, 'to-notes.md'))
      expect(opened).toEqual([{ folder: null, entry: notes }])
      opened.length = 0

      write(path.join(project.projectRoot, 'docs', 'plan.md'))
      const link = path.join(root, 'link')
      fs.symlinkSync(project.projectRoot, link)
      await opener.open(path.join(link, 'docs', 'plan.md'))
      expect(opened).toEqual([{ folder: project, entry: 'docs/plan.md' }])
      // A session's own file by its path there, another's by its real one.
      const named = path.join(link, 'docs', 'plan.md')
      expect(await opener.openNamed(named, project)).toBe('docs/plan.md')
      expect(await opener.openNamed(named, worktree)).toBe(`${project.projectRoot}/docs/plan.md`)
    },
  )

  it('names a file on Windows with slashes', async () => {
    const onWindows = new FileOpener({
      folders: () => [{ projectRoot: 'C:\\work\\app', worktreePath: null }],
      openInWindow: (asked) => opened.push(asked),
      path: path.win32,
      stat: async () => ({ isFile: () => true }),
      realpath: async (file) => file,
    })
    await onWindows.open('C:\\Users\\me\\My Notes.md')
    await onWindows.open('C:\\work\\app\\docs\\plan.md')
    expect(opened).toEqual([
      { folder: null, entry: 'C:/Users/me/My Notes.md' },
      { folder: { projectRoot: 'C:\\work\\app', worktreePath: null }, entry: 'docs/plan.md' },
    ])
    expect(await onWindows.openNamed('D:\\notes.md', null)).toBe('D:/notes.md')
  })

  describe('for a session that named the file', () => {
    it("gives the path of a file of the session's folder from there", async () => {
      const file = write(path.join(worktree.worktreePath!, 'docs', 'plan.md'))
      expect(await opener.openNamed(file, worktree)).toBe('docs/plan.md')
      // Also of one in another project's folder, inside the session's.
      const inner = write(path.join(project.projectRoot, 'packages', 'ui', 'README.md'))
      const innerProject = { projectRoot: path.dirname(inner), worktreePath: null }
      folders.push(innerProject)
      expect(await opener.openNamed(inner, project)).toBe('packages/ui/README.md')
      expect(await opener.openNamed(inner, innerProject)).toBe('README.md')
    })

    it('gives the full path of a file outside that folder, and of any without one', async () => {
      const inProject = write(path.join(project.projectRoot, 'docs', 'plan.md'))
      const inWorktree = write(path.join(worktree.worktreePath!, 'README.md'))
      const loose = write(path.join(root, 'loose', 'notes.md'))
      expect(await opener.openNamed(inProject, worktree)).toBe(outside(inProject))
      expect(await opener.openNamed(inWorktree, project)).toBe(outside(inWorktree))
      expect(await opener.openNamed(loose, project)).toBe(outside(loose))
      expect(await opener.openNamed(loose, null)).toBe(outside(loose))
      expect(await opener.openNamed(inWorktree, null)).toBe(outside(inWorktree))
    })

    it('gives that of any file, whatever its name', async () => {
      const source = write(path.join(project.projectRoot, 'src', 'a.ts'))
      expect(await opener.openNamed(source, project)).toBe('src/a.ts')
    })

    it('gives none for a path that names no file', async () => {
      fs.mkdirSync(path.join(root, 'folder.md'))
      for (const file of [path.join(root, 'folder.md'), path.join(root, 'gone.md'), 'a.md']) {
        expect(await opener.openNamed(file, project)).toBeNull()
        expect(await opener.openNamed(file, null)).toBeNull()
      }
    })
  })

  it('says where the folder a file is in is on disk', async () => {
    const plan = write(path.join(project.projectRoot, 'docs', 'plan.md'))
    expect(await opener.folderOf(plan)).toBe(project.projectRoot)
    expect(await opener.folderOf(write(path.join(root, 'loose', 'notes.md')))).toBeNull()
  })
})

describe('FileOpenRequests', () => {
  it('keeps requests until the page takes them, then sends each as it comes', () => {
    const send = vi.fn<(request: FileOpenRequest) => boolean>(() => true)
    const requests = new FileOpenRequests(send)
    requests.request(request('a.md'))
    expect(send).not.toHaveBeenCalled()
    expect(requests.take()).toEqual([request('a.md')])
    requests.request(request('b.md'))
    expect(send).toHaveBeenCalledWith(request('b.md'))
    expect(requests.take()).toEqual([])
  })

  it('keeps those the page could not take, and those after it loads again', () => {
    let taking = false
    const requests = new FileOpenRequests(() => taking)
    requests.take()
    requests.request(request('a.md'))
    requests.reset()
    taking = true
    requests.request(request('b.md'))
    expect(requests.take()).toEqual([request('a.md'), request('b.md')])
  })
})
