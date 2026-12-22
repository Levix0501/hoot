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
  let opened: {
    inWindow: FileOpenRequest[]
    documents: { file: string; folder: string | null }[]
    revealed: string[]
  }
  let opener: FileOpener

  beforeEach(() => {
    root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-file-opener-')))
    project = { projectRoot: path.join(root, 'app'), worktreePath: null }
    worktree = { projectRoot: project.projectRoot, worktreePath: path.join(root, 'app-fix') }
    fs.mkdirSync(project.projectRoot)
    fs.mkdirSync(worktree.worktreePath!)
    folders = [project, worktree]
    opened = { inWindow: [], documents: [], revealed: [] }
    opener = new FileOpener({
      folders: async () => folders,
      openInWindow: (asked) => opened.inWindow.push(asked),
      openDocument: (file, folder) => opened.documents.push({ file, folder }),
      reveal: (file) => opened.revealed.push(file),
    })
  })

  afterEach(async () => {
    await removeTestFolder(root)
  })

  it("opens a file of a project's folder or a worktree in the window", async () => {
    await opener.open(write(path.join(project.projectRoot, 'docs', 'plan.md')), 'markdown')
    await opener.open(write(path.join(worktree.worktreePath!, 'README.md')), 'markdown')
    expect(opened).toEqual({
      inWindow: [
        { folder: project, entry: 'docs/plan.md' },
        { folder: worktree, entry: 'README.md' },
      ],
      documents: [],
      revealed: [],
    })
  })

  it('opens a Markdown file elsewhere in a document window', async () => {
    const file = write(path.join(root, 'loose', 'notes.markdown'))
    await opener.open(file, 'markdown')
    expect(opened).toEqual({ inWindow: [], documents: [{ file, folder: null }], revealed: [] })
  })

  it('opens other files only when any may open, outside the folders in Finder', async () => {
    const inProject = write(path.join(project.projectRoot, 'src', 'a.ts'))
    const loose = write(path.join(root, 'loose', 'a.pdf'))
    await opener.open(inProject, 'markdown')
    await opener.open(loose, 'markdown')
    expect(opened).toEqual({ inWindow: [], documents: [], revealed: [] })
    await opener.open(inProject, 'any')
    await opener.open(loose, 'any')
    expect(opened).toEqual({
      inWindow: [{ folder: project, entry: 'src/a.ts' }],
      documents: [],
      revealed: [loose],
    })
  })

  it('opens nothing for a path that names no file, or one that is not full', async () => {
    fs.mkdirSync(path.join(root, 'folder.md'))
    await opener.open(path.join(root, 'folder.md'), 'any')
    await opener.open(path.join(root, 'missing.md'), 'any')
    await opener.open('relative.md', 'any')
    expect(opened).toEqual({ inWindow: [], documents: [], revealed: [] })
  })

  it.skipIf(process.platform === 'win32')(
    'finds the folder of a file through a symbolic link',
    async () => {
      write(path.join(project.projectRoot, 'docs', 'plan.md'))
      const link = path.join(root, 'link')
      fs.symlinkSync(project.projectRoot, link)
      await opener.open(path.join(link, 'docs', 'plan.md'), 'markdown')
      expect(opened.inWindow).toEqual([{ folder: project, entry: 'docs/plan.md' }])
      // A session's own file by its path there, another's by its real one.
      const named = path.join(link, 'docs', 'plan.md')
      expect(await opener.openNamed(named, project)).toBe('docs/plan.md')
      expect(await opener.openNamed(named, worktree)).toBe(`${project.projectRoot}/docs/plan.md`)
    },
  )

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
      expect(opened).toEqual({ inWindow: [], documents: [], revealed: [] })
    })

    it("gives the full path of a file of another project's folder or worktree", async () => {
      const inProject = write(path.join(project.projectRoot, 'docs', 'plan.md'))
      const inWorktree = write(path.join(worktree.worktreePath!, 'README.md'))
      expect(await opener.openNamed(inProject, worktree)).toBe(outside(inProject))
      expect(await opener.openNamed(inWorktree, project)).toBe(outside(inWorktree))
      expect(opened).toEqual({ inWindow: [], documents: [], revealed: [] })
    })

    it('opens a file elsewhere in a document window, and any without a folder', async () => {
      const loose = write(path.join(root, 'loose', 'notes.md'))
      const inWorktree = write(path.join(worktree.worktreePath!, 'docs', 'plan.md'))
      expect(await opener.openNamed(loose, project)).toBeNull()
      expect(await opener.openNamed(loose, null)).toBeNull()
      expect(await opener.openNamed(inWorktree, null)).toBeNull()
      expect(opened).toEqual({
        inWindow: [],
        documents: [
          { file: loose, folder: null },
          { file: loose, folder: null },
          { file: inWorktree, folder: worktree.worktreePath },
        ],
        revealed: [],
      })
    })

    it('opens nothing for a path that names no Markdown file', async () => {
      const source = write(path.join(project.projectRoot, 'src', 'a.ts'))
      fs.mkdirSync(path.join(root, 'folder.md'))
      for (const file of [
        source,
        path.join(root, 'folder.md'),
        path.join(root, 'gone.md'),
        'a.md',
      ]) {
        expect(await opener.openNamed(file, project)).toBeNull()
        expect(await opener.openNamed(file, null)).toBeNull()
      }
      expect(opened).toEqual({ inWindow: [], documents: [], revealed: [] })
    })
  })

  it("opens what a document's links lead to, a project's from one of a project in windows", async () => {
    const loose = write(path.join(root, 'loose', 'notes.md'))
    const other = write(path.join(root, 'loose', 'other.md'))
    const plan = write(path.join(project.projectRoot, 'docs', 'plan.md'))
    const readme = write(path.join(project.projectRoot, 'README.md'))
    const source = write(path.join(project.projectRoot, 'src', 'a.ts'))
    await opener.openLinked(other, loose)
    await opener.openLinked(readme, loose)
    expect(opened).toEqual({
      inWindow: [{ folder: project, entry: 'README.md' }],
      documents: [{ file: other, folder: null }],
      revealed: [],
    })
    opened.inWindow = []
    opened.documents = []
    await opener.openLinked(readme, plan)
    await opener.openLinked(source, plan)
    expect(opened).toEqual({
      inWindow: [{ folder: project, entry: 'src/a.ts' }],
      documents: [{ file: readme, folder: project.projectRoot }],
      revealed: [],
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
