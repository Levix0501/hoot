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

/** A request to open a file of a project's folder. */
function request(entry: string): FileOpenRequest {
  return { folder: { projectRoot: '/work/app', worktreePath: null }, entry }
}

describe('FileOpener', () => {
  let root: string
  let project: PanelFolder
  let worktree: PanelFolder
  let opened: { inWindow: FileOpenRequest[]; documents: string[]; revealed: string[] }
  let opener: FileOpener

  beforeEach(() => {
    root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-file-opener-')))
    project = { projectRoot: path.join(root, 'app'), worktreePath: null }
    worktree = { projectRoot: project.projectRoot, worktreePath: path.join(root, 'app-fix') }
    fs.mkdirSync(project.projectRoot)
    fs.mkdirSync(worktree.worktreePath!)
    opened = { inWindow: [], documents: [], revealed: [] }
    opener = new FileOpener({
      folders: async () => [project, worktree],
      openInWindow: (asked) => opened.inWindow.push(asked),
      openDocument: (file) => opened.documents.push(file),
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
    expect(opened).toEqual({ inWindow: [], documents: [file], revealed: [] })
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
    },
  )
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
