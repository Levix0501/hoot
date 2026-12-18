import nodePath from 'node:path'
import { describe, expect, it } from 'vitest'
import type { PanelFolder } from '../../shared/files'
import { markdownArguments, namedFilePath, placeOfFile, type FolderAt } from './file-places'

const project: PanelFolder = { projectRoot: '/work/app', worktreePath: null }
const worktree: PanelFolder = { projectRoot: '/work/app', worktreePath: '/work/app/.trees/fix' }
const other: PanelFolder = { projectRoot: '/work/site', worktreePath: null }

const folders: FolderAt[] = [
  { folder: project, root: '/work/app' },
  { folder: worktree, root: '/work/app/.trees/fix' },
  { folder: other, root: '/work/site' },
]

/** The place of a file among `folders`, on macOS. */
function place(file: string) {
  return placeOfFile(file, folders, nodePath.posix)
}

/** The full path a session in `/work/app` names, on macOS. */
function named(text: string) {
  return namedFilePath(text, '/work/app', '/home/me', nodePath.posix)
}

describe('placeOfFile', () => {
  it("gives a file's folder and its path from there", () => {
    expect(place('/work/app/docs/plan.md')).toEqual({ folder: project, entry: 'docs/plan.md' })
    expect(place('/work/site/README.md')).toEqual({ folder: other, entry: 'README.md' })
  })

  it('picks the innermost folder, as a worktree inside its project', () => {
    expect(place('/work/app/.trees/fix/README.md')).toEqual({
      folder: worktree,
      entry: 'README.md',
    })
  })

  it('gives none for a file outside the folders, a folder of a similar name, or a root', () => {
    expect(place('/elsewhere/notes.md')).toBeNull()
    expect(place('/work/application/notes.md')).toBeNull()
    expect(place('/work/app')).toBeNull()
  })

  it('takes Windows paths', () => {
    const windows: FolderAt[] = [
      {
        folder: { projectRoot: String.raw`C:\work\app`, worktreePath: null },
        root: String.raw`C:\work\app`,
      },
    ]
    expect(placeOfFile(String.raw`C:\work\app\docs\plan.md`, windows, nodePath.win32)).toEqual({
      folder: windows[0]!.folder,
      entry: 'docs/plan.md',
    })
    expect(placeOfFile(String.raw`D:\work\app\plan.md`, windows, nodePath.win32)).toBeNull()
  })
})

describe('markdownArguments', () => {
  it('gives the Markdown files among the arguments, from the folder Hoot started in', () => {
    expect(
      markdownArguments(
        ['--background', 'notes.md', '/abs/README.markdown', 'image.png', '.'],
        '/home/me',
        nodePath.posix,
      ),
    ).toEqual(['/home/me/notes.md', '/abs/README.markdown'])
  })

  it('takes Windows paths', () => {
    expect(
      markdownArguments([String.raw`C:\notes\todo.md`], String.raw`C:\Users\me`, nodePath.win32),
    ).toEqual([String.raw`C:\notes\todo.md`])
  })
})

describe('namedFilePath', () => {
  it('reads a path from the folder, from home, or as it is', () => {
    expect(named('docs/plan.md')).toBe('/work/app/docs/plan.md')
    expect(named('./plan.md')).toBe('/work/app/plan.md')
    expect(named('../site/README.md')).toBe('/work/site/README.md')
    expect(named('~/notes.md')).toBe('/home/me/notes.md')
    expect(named('/abs/notes.md')).toBe('/abs/notes.md')
  })

  it("gives none for another user's home", () => {
    expect(named('~other/notes.md')).toBeNull()
    expect(named('~')).toBeNull()
  })

  it('takes Windows paths', () => {
    expect(
      namedFilePath(
        String.raw`~\notes.md`,
        String.raw`C:\work`,
        String.raw`C:\Users\me`,
        nodePath.win32,
      ),
    ).toBe(String.raw`C:\Users\me\notes.md`)
    expect(
      namedFilePath('docs/plan.md', String.raw`C:\work`, String.raw`C:\Users\me`, nodePath.win32),
    ).toBe(String.raw`C:\work\docs\plan.md`)
  })
})
