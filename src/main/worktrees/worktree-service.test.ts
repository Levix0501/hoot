import fs from 'node:fs'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { WorktreeInfo } from '../../shared/worktrees'
import { removeTestFolder } from '../test-support'
import { DELETING_PREFIX, deleteFolder } from './delete-folder'
import { PROJECT_MARKER, WorktreeLayout } from './layout'
import type { GitContext } from './repositories'
import {
  addBranch,
  branches,
  git,
  linkedWorktrees,
  makeRepository,
  makeSandbox,
} from './test-support'
import { openDatabase } from '../database/database'
import { WorktreeService, deepestFirst, type WorktreeServiceOptions } from './worktree-service'
import { WorktreeStore } from './worktree-store'

/** How the tests have a worktree listed as being deleted. */
function beingDeleted(worktreePath: string): string {
  return `${worktreePath} (being deleted)`
}

describe('deepestFirst', () => {
  it('orders members by depth, deepest first', () => {
    const members = ['inner', 'loose', 'inner/deep', 'a/b/c'].map((relativePath) => ({
      relativePath,
    }))
    expect(deepestFirst(members).map((member) => member.relativePath)).toEqual([
      'a/b/c',
      'inner/deep',
      'inner',
      'loose',
    ])
  })
})

/** Every file below a folder, by its path relative to it, with what it holds. */
function contents(folder: string): Record<string, string> {
  const files: Record<string, string> = {}
  const walk = (directory: string) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name)
      if (entry.isDirectory()) walk(file)
      else files[path.relative(folder, file)] = fs.readFileSync(file, 'utf8')
    }
  }
  walk(folder)
  return files
}

/** What a project's folder of worktrees holds, but its marker. */
function inFolder(folder: string): string[] {
  return fs.readdirSync(folder).filter((name) => name !== PROJECT_MARKER)
}

/** An issue with that number, with its own branch or none. */
const forIssue = (id: number, branch: string | null = null) => ({ id, branch })

/** Commits a file in a member of a worktree, or in a repository. */
function commitIn(directory: string, file: string): void {
  fs.writeFileSync(path.join(directory, file), `${file}\n`)
  git(directory, 'add', '.')
  git(directory, 'commit', '-q', '-m', file)
}

describe('WorktreeService', () => {
  let root: string
  let home: string
  let context: GitContext
  let service: WorktreeService
  let project: string
  let inner: string
  let deep: string
  let W: string
  let db: ReturnType<typeof openDatabase>
  let records: WorktreeStore
  /** What else Hoot keeps of the project's worktrees, as the tests set it. */
  let kept: { saved: string[]; open: string[] }
  /** The titles of the project's issues, by their ids, as the tests set them. */
  let titles: Map<number, string>
  /** The deletions of folders moved aside that the service started, in the order it started them. */
  let deletions: Array<Promise<string | null>>

  function makeService(
    options: Partial<Pick<WorktreeServiceOptions, 'intervalMs' | 'prepare' | 'gitContext'>> = {},
  ): WorktreeService {
    return new WorktreeService({
      layout: new WorktreeLayout(W, home),
      records,
      gitContext: async () => context,
      issueTitle: (projectRoot, issueId) =>
        projectRoot === project ? (titles.get(issueId) ?? null) : null,
      keeping: {
        savedSessionPaths: (projectRoot) => (projectRoot === project ? kept.saved : []),
        hasOpenSessions: (projectRoot, worktreePath) =>
          projectRoot === project && kept.open.includes(worktreePath),
      },
      ...options,
      deleteFolder: (folder) => {
        const deletion = deleteFolder(folder)
        deletions.push(deletion)
        return deletion
      },
    })
  }

  beforeEach(() => {
    ;({ root, home, context } = makeSandbox('hoot-worktrees-'))
    db = openDatabase(path.join(root, 'data', 'hoot.db'))
    records = new WorktreeStore(db)
    W = path.join(home, '.hoot', 'worktrees')
    project = makeRepository(path.join(root, 'project'))
    fs.writeFileSync(path.join(project, '.gitignore'), '/inner/\n')
    git(project, 'add', '.')
    git(project, 'commit', '-q', '-m', 'ignore inner')
    addBranch(project, 'develop')
    inner = makeRepository(path.join(project, 'inner'))
    fs.writeFileSync(path.join(inner, '.gitignore'), '/deep/\n')
    git(inner, 'add', '.')
    git(inner, 'commit', '-q', '-m', 'ignore deep')
    addBranch(inner, 'develop')
    deep = makeRepository(path.join(inner, 'deep'))
    kept = { saved: [], open: [] }
    titles = new Map()
    deletions = []
    service = makeService()
  })

  afterEach(async () => {
    service.dispose()
    db.close()
    await removeTestFolder(root)
  })

  /** Starts on the project and waits until its inner repositories have been found. */
  async function start(): Promise<void> {
    service.addProject(project)
    await service.newWorktreeOptions(project)
  }

  async function listed(): Promise<WorktreeInfo[]> {
    return (await service.listAll())[project] ?? []
  }

  /**
   * Deletes a worktree of the project as Delete does, discarding work that
   * would be lost when asked to; `closeSessions` stands in for closing its
   * sessions.
   */
  function deleteWorktree(
    worktreePath: string,
    { discard = false, closeSessions = async () => {} } = {},
  ) {
    return service.delete(project, worktreePath, { discard, closeSessions })
  }

  /** Waits until the folders moved aside are deleted, with why any could not be. */
  async function deletedAside(): Promise<Array<string | null>> {
    return Promise.all(deletions)
  }

  /** Each worktree as the service last read it, without reading them again: its root, lock and inner members. */
  async function lastRead(): Promise<Array<[string, boolean, string[]]>> {
    return (await listed()).map((worktree) => [
      worktree.path,
      worktree.locked,
      worktree.innerMembers,
    ])
  }

  it('lists the linked worktrees directly in the project folder, by display name, with their state and inner members', async () => {
    // Made with git in the project folder, as Hoot makes them.
    const folder = path.join(W, 'project')
    git(project, 'worktree', 'add', '-q', '-b', 'zeta', path.join(folder, 'z'))
    git(project, 'worktree', 'add', '-q', '--detach', path.join(folder, 'd'))
    git(project, 'worktree', 'add', '-q', '-b', 'alpha', path.join(folder, 'a'))
    git(project, 'worktree', 'lock', '--reason', 'on usb', path.join(folder, 'a'))
    git(project, 'worktree', 'add', '-q', '-b', 'beta', path.join(folder, 'b'))
    git(inner, 'worktree', 'add', '-q', '-b', 'beta', path.join(folder, 'b', 'inner'))
    fs.rmSync(path.join(folder, 'b'), { recursive: true })
    // Gone, but kept while a session of it is open.
    kept.open = [path.join(folder, 'b')]
    git(inner, 'worktree', 'add', '-q', '-b', 'zeta', path.join(folder, 'z', 'inner'))
    // A linked worktree of an inner repository outside any worktree is no member.
    git(deep, 'worktree', 'add', '-q', '-b', 'loner', path.join(root, 'loner'))
    // The project repository's other linked worktrees are not worktrees.
    const outside = path.join(root, 'outside')
    git(project, 'worktree', 'add', '-q', '-b', 'ext', outside)
    git(project, 'worktree', 'add', '-q', '-b', 'deeper', path.join(folder, 'deeper', 'd'))
    git(project, 'worktree', 'add', '-q', '-b', 'side', path.join(project, '.claude', 'side'))
    await start()

    const short = git(path.join(folder, 'd'), 'rev-parse', '--short', 'HEAD')
    const worktrees = await listed()
    expect(
      worktrees.map((worktree) => worktree.displayName).toSorted((a, b) => a.localeCompare(b)),
    ).toEqual(['alpha', 'beta', 'zeta', short].toSorted((a, b) => a.localeCompare(b)))
    // Newest first: their folders' creation times, which the rows show.
    expect(worktrees.map((worktree) => worktree.createdAt)).toEqual(
      worktrees.map((worktree) => worktree.createdAt).toSorted((a, b) => b - a),
    )
    const byName = Object.fromEntries(worktrees.map((worktree) => [worktree.displayName, worktree]))
    expect(byName.alpha).toMatchObject({
      path: path.join(folder, 'a'),
      branch: 'alpha',
      displayName: 'alpha',
      name: null,
      missing: false,
      deleting: false,
      locked: true,
      lockReason: 'on usb',
      innerMembers: [],
    })
    expect(byName.beta).toMatchObject({ missing: true, locked: false, innerMembers: ['inner'] })
    expect(byName.zeta).toMatchObject({ missing: false, innerMembers: ['inner'] })
    expect(byName[short]).toMatchObject({ branch: null, path: path.join(folder, 'd') })
    expect(await service.isWorktreeOf(project, path.join(folder, 'z'))).toBe(true)
    expect(await service.isWorktreeOf(project, path.join(folder, 'b'))).toBe(false)
    expect(await service.isWorktreeOf(project, outside)).toBe(false)
    expect(await service.isWorktreeOf(project, project)).toBe(false)
  })

  it('reports the worktrees it first reads, also when there are none, and then only changes', async () => {
    const changes: [string, WorktreeInfo[]][] = []
    service.on('changed', (changedRoot, worktrees) => changes.push([changedRoot, worktrees]))
    service.addProject(project)
    expect(await listed()).toEqual([])
    expect(changes).toEqual([[project, []]])

    // Read again, as before a session starts in a worktree: nothing changed.
    expect(await service.currentWorktree(project, path.join(W, 'project', 'none'))).toBeNull()
    expect(changes).toEqual([[project, []]])
  })

  it('reads the worktrees again within a second of one added, removed, locked or unlocked outside Hoot, and for any other change when asked', async () => {
    service.dispose()
    service = makeService({ intervalMs: 50 })
    await start()
    const R = await named('Feat R', [{ relativePath: 'inner', base: 'main' }])
    const events = reports()

    // Outside Hoot: an inner member removed, which leaves the registrations
    // of the project repository's linked worktrees as they were.
    git(inner, 'worktree', 'remove', path.join(R, 'inner'))
    await delay(500)
    expect(events).toEqual([])
    expect(await lastRead()).toEqual([[R, false, ['inner']]])
    // As when the window gets the focus.
    service.refreshAll()
    await expect.poll(lastRead).toEqual([[R, false, []]])

    // Locked, unlocked, and worktrees added in and out of the project folder,
    // as by an agent: Git locks a worktree while it adds it.
    git(project, 'worktree', 'lock', '--reason', 'kept', R)
    await expect.poll(lastRead).toEqual([[R, true, []]])
    git(project, 'worktree', 'unlock', R)
    await expect.poll(lastRead).toEqual([[R, false, []]])
    const added = path.join(W, 'project', 'added')
    git(project, 'worktree', 'add', '-q', '-b', 'added', added)
    git(project, 'worktree', 'add', '-q', '-b', 'elsewhere', path.join(root, 'elsewhere'))
    await expect.poll(lastRead).toEqual([
      [added, false, []],
      [R, false, []],
    ])

    // Deleted again, as by an agent: Hoot forgets the one it made.
    git(project, 'worktree', 'remove', R)
    git(project, 'worktree', 'remove', added)
    await expect.poll(() => events.at(-1)).toEqual(['changed', []])
    expect(events).toContainEqual(['removed', [R]])
    expect(records.forProject(project).size).toBe(0)
    expect(branches(project)).toEqual(expect.arrayContaining(['feat-r', 'added']))
  })

  it('reads a worktree it creates once it is created, not halfway', async () => {
    service.dispose()
    service = makeService({ intervalMs: 20 })
    await start()
    // The project repository's member is checked out a while before the inner one is added.
    fs.writeFileSync(path.join(project, '.git', 'hooks', 'post-checkout'), '#!/bin/sh\nsleep 1\n', {
      mode: 0o755,
    })
    const changes: WorktreeInfo[][] = []
    service.on('changed', (_root, worktrees) => changes.push(worktrees))
    const created = await service.create({
      projectRoot: project,
      branch: 'feat/h',
      base: 'main',
      nested: [{ relativePath: 'inner', base: 'main' }],
    })
    if (!created.ok) throw new Error(created.message)
    await delay(200)
    expect(changes).toMatchObject([
      [{ path: created.path, locked: false, innerMembers: ['inner'] }],
    ])
  })

  it('reads the worktrees again for a worktree about to be used, and goes no further when it changed', async () => {
    await start()
    const make = async (branch: string) => {
      const created = await service.create({
        projectRoot: project,
        branch,
        base: 'main',
        nested: [],
      })
      if (!created.ok) throw new Error(created.message)
      return created.path
    }
    const gone = await make('w-gone')
    const missing = await make('w-missing')
    const locked = await make('w-locked')
    const back = await make('w-back')
    const changes: WorktreeInfo[][] = []
    service.on('changed', (_root, worktrees) => changes.push(worktrees))
    const shown = () => changes.at(-1) ?? []

    git(project, 'worktree', 'remove', gone)
    expect(await service.currentWorktree(project, gone)).toBeNull()
    expect(shown().map((worktree) => worktree.path)).not.toContain(gone)
    // Gone already: there is nothing more to remove.
    expect(await service.removeMissing(project, gone)).toEqual({ ok: true })

    // Gone, but kept while their sessions are open.
    kept.open = [missing, back]
    fs.rmSync(missing, { recursive: true })
    expect(await service.currentWorktree(project, missing)).toMatchObject({ missing: true })
    expect(shown().find((worktree) => worktree.path === missing)).toMatchObject({ missing: true })

    git(project, 'worktree', 'lock', locked)
    expect(await service.currentWorktree(project, locked)).toMatchObject({ locked: true })
    expect(shown().find((worktree) => worktree.path === locked)).toMatchObject({ locked: true })

    // Missing when last shown, then back: Remove reads again and leaves it.
    fs.renameSync(back, `${back}.away`)
    service.refreshAll()
    await expect.poll(() => shown().find((worktree) => worktree.path === back)?.missing).toBe(true)
    fs.renameSync(`${back}.away`, back)
    expect(await service.removeMissing(project, back)).toEqual({
      ok: false,
      message: 'The folder of the worktree exists; delete the worktree instead.',
    })
    expect(shown().find((worktree) => worktree.path === back)).toMatchObject({ missing: false })
    expect(linkedWorktrees(project).map((entry) => entry.path)).toContain(back)
  })

  it('neither deletes, removes nor plans anything for the other linked worktrees of the project repository', async () => {
    const ext = path.join(root, 'ext')
    git(project, 'worktree', 'add', '-q', '-b', 'ext', ext)
    const gone = path.join(root, 'gone')
    git(project, 'worktree', 'add', '-q', '-b', 'gone', gone)
    fs.rmSync(gone, { recursive: true })
    await start()
    expect(await listed()).toEqual([])

    expect(await service.losses(project, ext)).toMatchObject({ ok: false })
    expect(await deleteWorktree(ext, { discard: true })).toMatchObject({
      ok: false,
      reason: 'failed',
    })
    expect(await service.planMerge(project, ext)).toMatchObject({ ok: false })
    expect(await service.removeMissing(project, gone)).toMatchObject({ ok: false })
    expect(await service.currentWorktree(project, ext)).toBeNull()
    expect(fs.existsSync(ext)).toBe(true)
    expect(linkedWorktrees(project).toSorted((a, b) => a.path.localeCompare(b.path))).toEqual([
      { path: ext, prunable: false },
      { path: gone, prunable: true },
    ])
    expect(branches(project)).toEqual(expect.arrayContaining(['ext', 'gone']))
  })

  it('looks for inner repositories when the dialog opens or before a check, not when reading the worktrees again', async () => {
    await start()
    const created = await service.create({
      projectRoot: project,
      branch: 'feat/i',
      base: 'main',
      nested: [],
    })
    if (!created.ok) throw new Error(created.message)
    const R = created.path
    const later = makeRepository(path.join(project, 'later'))
    git(later, 'worktree', 'add', '-q', '-b', 'feat/i', path.join(R, 'later'))

    service.refreshAll()
    expect(await service.currentWorktree(project, R)).toMatchObject({ innerMembers: [] })
    await service.newWorktreeOptions(project)
    expect(await listed()).toMatchObject([{ path: R, innerMembers: ['later'] }])
  })

  it("tells the folders of a project's repositories, also right after it starts, and none of a project not in the list", async () => {
    expect(await service.repositories(project)).toEqual([])
    service.addProject(project)
    expect(await service.repositories(project)).toEqual([project, inner, deep])
  })

  it('offers no new worktree for a project that is not a Git repository or not in the list', async () => {
    const plain = path.join(root, 'plain')
    fs.mkdirSync(plain)
    fs.writeFileSync(path.join(plain, 'notes.md'), 'notes\n')
    service.addProject(plain)
    expect(await service.newWorktreeOptions(plain)).toEqual({
      ok: false,
      message: 'This project is not a Git repository, so it cannot have worktrees.',
    })
    expect((await service.listAll())[plain]).toEqual([])
    expect(await service.newWorktreeOptions(path.join(root, 'elsewhere'))).toEqual({
      ok: false,
      message: 'This project is no longer in the list.',
    })
  })

  it("makes a project's folder ready before it offers a new worktree, or creates an issue's", async () => {
    const plain = path.join(root, 'plain')
    fs.mkdirSync(plain)
    const asked: string[] = []
    let refusal: string | null = 'No room left.'
    service.dispose()
    service = makeService({
      prepare: async (projectRoot) => {
        asked.push(projectRoot)
        if (refusal !== null) return { ok: false, message: refusal }
        makeRepository(projectRoot)
        return { ok: true }
      },
    })
    service.addProject(plain)
    expect(await service.newWorktreeOptions(plain)).toEqual({ ok: false, message: 'No room left.' })
    refusal = null
    expect(await service.createForIssue(plain, forIssue(1))).toMatchObject({
      ok: true,
      branch: 'issue-1',
    })
    expect(asked).toEqual([plain, plain])
  })

  it('offers no new worktree while Git is not installed, and says so', async () => {
    service.dispose()
    service = makeService({
      gitContext: () => Promise.reject(new Error('Git is not installed.')),
    })
    service.addProject(project)
    const answer = { ok: false, message: 'Git is not installed.' }
    expect(await service.newWorktreeOptions(project)).toEqual(answer)
    expect(await service.createForIssue(project, forIssue(1))).toMatchObject(answer)
  })

  it('offers the branches and inner repositories, checks names, and previews the location', async () => {
    await start()
    expect(await service.newWorktreeOptions(project)).toEqual({
      ok: true,
      options: {
        branches: ['develop', 'main'],
        current: 'main',
        nested: [
          {
            relativePath: 'inner',
            branches: ['develop', 'main'],
            current: 'main',
            hasCommits: true,
          },
          { relativePath: 'inner/deep', branches: ['main'], current: 'main', hasCommits: true },
        ],
        source: null,
      },
    })
    expect(await service.isValidBranchName('feat/login')).toBe(true)
    expect(await service.isValidBranchName('bad..name')).toBe(false)
    expect(await service.isValidBranchName('@{-1}')).toBe(false)
    expect(await service.isValidBranchName('')).toBe(false)
    expect(await service.previewPath(project, 'feat/login')).toEqual({
      path: path.join(W, 'project', 'feat-login'),
      displayPath: path.join('~', '.hoot', 'worktrees', 'project', 'feat-login'),
    })
    expect(fs.existsSync(W)).toBe(false)
  })

  it('offers the branch each member of a worktree has checked out now, for a new worktree made from it', async () => {
    await start()
    const created = await service.create({
      projectRoot: project,
      branch: 'feat/s',
      base: 'develop',
      nested: [{ relativePath: 'inner', base: 'develop' }],
    })
    if (!created.ok) throw new Error(created.message)
    const R = created.path
    // Its inner member moved on to a branch of its own.
    git(path.join(R, 'inner'), 'checkout', '-q', '-b', 'feat/s-inner')
    expect(await service.newWorktreeOptions(project, R)).toMatchObject({
      ok: true,
      options: {
        current: 'main',
        source: {
          branch: 'feat/s',
          innerMembers: [{ relativePath: 'inner', branch: 'feat/s-inner' }],
        },
      },
    })

    git(R, 'checkout', '-q', '--detach')
    expect(await service.newWorktreeOptions(project, R)).toMatchObject({
      ok: true,
      options: { source: { branch: null } },
    })

    const gone = path.join(W, 'project', 'gone')
    expect(await service.newWorktreeOptions(project, gone)).toEqual({
      ok: false,
      message: `The worktree no longer exists: ${gone}`,
    })
  })

  it('creates a worktree with inner members, each from its base branch', async () => {
    await start()
    const result = await service.create({
      projectRoot: project,
      branch: 'feat/x',
      base: 'develop',
      nested: [
        { relativePath: 'inner', base: 'develop' },
        { relativePath: 'inner/deep', base: 'main' },
      ],
    })
    const R = path.join(W, 'project', 'feat-x')
    expect(result).toEqual({ ok: true, path: R, warning: null })
    expect(linkedWorktrees(project)).toEqual([{ path: R, prunable: false }])
    expect(linkedWorktrees(inner)).toEqual([{ path: path.join(R, 'inner'), prunable: false }])
    expect(linkedWorktrees(deep)).toEqual([
      { path: path.join(R, 'inner', 'deep'), prunable: false },
    ])
    expect(git(R, 'rev-parse', 'HEAD')).toBe(git(project, 'rev-parse', 'develop'))
    expect(git(path.join(R, 'inner'), 'rev-parse', 'HEAD')).toBe(git(inner, 'rev-parse', 'develop'))
    expect(git(R, 'branch', '--show-current')).toBe('feat/x')
    expect((await listed()).map((worktree) => worktree.innerMembers)).toEqual([
      ['inner', 'inner/deep'],
    ])
  })

  it('creates nothing when a repository already has the branch or a base branch is unknown', async () => {
    git(deep, 'branch', 'taken')
    await start()
    const nested = [{ relativePath: 'inner/deep', base: 'main' }]
    expect(
      await service.create({ projectRoot: project, branch: 'taken', base: 'main', nested }),
    ).toEqual({
      ok: false,
      reason: 'branch-exists',
      message: 'A branch named taken already exists in inner/deep.',
    })
    expect(
      await service.create({ projectRoot: project, branch: 'new', base: 'nope', nested: [] }),
    ).toMatchObject({ ok: false, reason: 'invalid' })
    expect(
      await service.create({ projectRoot: project, branch: 'a..b', base: 'main', nested: [] }),
    ).toMatchObject({ ok: false, reason: 'invalid' })
    expect(fs.existsSync(W)).toBe(false)
    expect(branches(project)).toEqual(['develop', 'main'])
  })

  it('names a worktree after the name typed, with a branch from it, and records both', async () => {
    await start()
    const request = {
      projectRoot: project,
      name: 'Fix login bug',
      agentId: 'agent-1' as const,
      base: 'main',
      nested: [],
    }
    const created = await service.createNamed(request)
    const first = path.join(W, 'project', 'fix-login-bug')
    expect(created).toEqual({
      ok: true,
      path: first,
      branch: 'fix-login-bug',
      name: 'Fix login bug',
      warning: null,
    })
    const record = records.forProject(project).get(first)
    expect(record).toMatchObject({ name: 'Fix login bug' })
    expect(record!.createdAt).toBeGreaterThan(0)
    expect((await listed()).find((worktree) => worktree.path === first)).toMatchObject({
      name: 'Fix login bug',
      branch: 'fix-login-bug',
      createdAt: record!.createdAt,
    })

    // A branch of the name exists already: the next attempt gets -2.
    const again = await service.createNamed(request)
    expect(again).toMatchObject({ ok: true, branch: 'fix-login-bug-2', name: 'Fix login bug' })
  })

  it('gives a blank or untransliterable name a random branch, and keeps the name typed', async () => {
    await start()
    const blank = await service.createNamed({
      projectRoot: project,
      name: '   ',
      agentId: 'agent-1',
      base: 'main',
      nested: [],
    })
    expect(blank.ok).toBe(true)
    if (!blank.ok) return
    expect(blank.branch).toMatch(/^[a-z]+-[a-z]+-[a-z]+$/)
    // Both lines of a worktree made without a name show the random name.
    expect(blank.name).toBe(blank.branch)

    const typed = await service.createNamed({
      projectRoot: project,
      name: '修复登录 bug',
      agentId: 'agent-1',
      base: 'main',
      nested: [],
    })
    expect(typed.ok).toBe(true)
    if (!typed.ok) return
    expect(typed.name).toBe('修复登录 bug')
    expect(typed.branch).toMatch(/^[a-z]+-[a-z]+-[a-z]+$/)
  })

  it('tells a branch already in an included inner repository, and adds -2', async () => {
    git(inner, 'branch', 'same')
    await start()
    const created = await service.createNamed({
      projectRoot: project,
      name: 'same',
      agentId: 'agent-1',
      base: 'main',
      nested: [{ relativePath: 'inner', base: 'main' }],
    })
    expect(created).toMatchObject({ ok: true, branch: 'same-2' })
  })

  it('undoes what it created when a member cannot be created', async () => {
    // `feat` blocks the creation of `feat/z` in inner/deep only.
    git(deep, 'branch', 'feat')
    await start()
    const result = await service.create({
      projectRoot: project,
      branch: 'feat/z',
      base: 'main',
      nested: [
        { relativePath: 'inner', base: 'main' },
        { relativePath: 'inner/deep', base: 'main' },
      ],
    })
    expect(result).toMatchObject({ ok: false, reason: 'failed' })
    expect(result.ok === false && result.message).toContain("refs/heads/feat' exists")
    for (const repository of [project, inner, deep]) {
      expect(linkedWorktrees(repository)).toEqual([])
      expect(branches(repository)).not.toContain('feat/z')
    }
    expect(fs.existsSync(path.join(W, 'project'))).toBe(false)
    expect(await listed()).toEqual([])
  })

  it('keeps a member whose post-checkout hook fails, and returns the hook output as a warning', async () => {
    fs.writeFileSync(
      path.join(project, '.git', 'hooks', 'post-checkout'),
      '#!/bin/sh\necho "hook says no" >&2\nexit 1\n',
      { mode: 0o755 },
    )
    await start()
    const result = await service.create({
      projectRoot: project,
      branch: 'feat/h',
      base: 'main',
      nested: [{ relativePath: 'inner', base: 'main' }],
    })
    expect(result.ok).toBe(true)
    expect(result.ok && result.warning).toContain('hook says no')
    expect(linkedWorktrees(inner)).toHaveLength(1)
  })

  it("creates an issue's worktree from the branch checked out, with the inner repositories the dialog includes", async () => {
    // The project's base branch is the one checked out; inner has a branch of
    // that name, inner/deep only the one it has checked out.
    git(project, 'checkout', '-q', 'develop')
    // An inner repository without commits is left out.
    const empty = path.join(project, 'empty')
    fs.mkdirSync(empty)
    git(empty, 'init', '-q', '-b', 'main')
    await start()
    const result = await service.createForIssue(project, forIssue(12))
    const branch = 'issue-12'
    const R = path.join(W, 'project', branch)
    expect(result).toEqual({ ok: true, path: R, branch, warning: null })
    expect(linkedWorktrees(project)).toEqual([{ path: R, prunable: false }])
    expect(linkedWorktrees(inner)).toEqual([{ path: path.join(R, 'inner'), prunable: false }])
    expect(linkedWorktrees(deep)).toEqual([
      { path: path.join(R, 'inner', 'deep'), prunable: false },
    ])
    expect(linkedWorktrees(empty)).toEqual([])
    expect(fs.existsSync(path.join(R, 'empty'))).toBe(false)
    expect(git(R, 'rev-parse', 'HEAD')).toBe(git(project, 'rev-parse', 'develop'))
    expect(git(path.join(R, 'inner'), 'rev-parse', 'HEAD')).toBe(git(inner, 'rev-parse', 'develop'))
    expect(git(path.join(R, 'inner', 'deep'), 'rev-parse', 'HEAD')).toBe(
      git(deep, 'rev-parse', 'main'),
    )
    for (const member of [R, path.join(R, 'inner'), path.join(R, 'inner', 'deep')]) {
      expect(git(member, 'branch', '--show-current')).toBe(branch)
      // Hoot writes nothing in the worktree.
      expect(git(member, 'status', '--porcelain')).toBe('')
    }
    // Recorded as the issue's.
    expect(await listed()).toMatchObject([
      { path: R, branch, name: null, issueId: 12, innerMembers: ['inner', 'inner/deep'] },
    ])
  })

  it("creates an issue's worktree on the issue's own branch, in a folder named after it", async () => {
    await start()
    const branch = 'fix/login-error'
    const result = await service.createForIssue(project, forIssue(5, branch))
    const R = path.join(W, 'project', 'fix-login-error')
    expect(result).toEqual({ ok: true, path: R, branch, warning: null })
    for (const member of [R, path.join(R, 'inner'), path.join(R, 'inner', 'deep')]) {
      expect(git(member, 'branch', '--show-current')).toBe(branch)
    }
    expect(await listed()).toMatchObject([{ path: R, branch, displayName: branch, issueId: 5 }])
  })

  it("names an issue's own branch with -2, -3 and on while a repository has it, or has a branch in its folder", async () => {
    git(inner, 'branch', 'fix/login-error')
    git(project, 'branch', 'fix/login-error-2/old')
    await start()
    const result = await service.createForIssue(project, forIssue(5, 'fix/login-error'))
    expect(result).toMatchObject({ ok: true, branch: 'fix/login-error-3' })
    expect(branches(deep)).toEqual(['fix/login-error-3', 'main'])
  })

  it("makes the slashes of an issue's own branch hyphens where a repository has a branch named as one of its folders", async () => {
    // Git keeps the branch fix where the branch fix/login-error would have its folder.
    git(deep, 'branch', 'fix')
    await start()
    const result = await service.createForIssue(project, forIssue(5, 'fix/login-error'))
    const R = path.join(W, 'project', 'fix-login-error')
    expect(result).toEqual({ ok: true, path: R, branch: 'fix-login-error', warning: null })
    expect(branches(deep)).toEqual(['fix', 'fix-login-error', 'main'])
    expect(await listed()).toMatchObject([{ path: R, issueId: 5 }])
  })

  it("names an issue's branch with -2, -3 and on while a repository that takes part has the name", async () => {
    git(deep, 'branch', 'issue-7')
    git(project, 'branch', 'issue-7-2')
    await start()
    const result = await service.createForIssue(project, forIssue(7))
    const R = path.join(W, 'project', 'issue-7-3')
    expect(result).toEqual({ ok: true, path: R, branch: 'issue-7-3', warning: null })
    expect(branches(project)).toEqual(['develop', 'issue-7-2', 'issue-7-3', 'main'])
    expect(branches(inner)).toEqual(['develop', 'issue-7-3', 'main'])
    expect(branches(deep)).toEqual(['issue-7', 'issue-7-3', 'main'])

    // Named `issue-<id>` also when its worktree's folder is taken.
    fs.mkdirSync(path.join(W, 'project', 'issue-9'), { recursive: true })
    expect(await service.createForIssue(project, forIssue(9))).toEqual({
      ok: true,
      path: path.join(W, 'project', 'issue-9-2'),
      branch: 'issue-9',
      warning: null,
    })
  })

  it("creates no issue's worktree when the base branch of the project or of an inner repository cannot be told", async () => {
    git(project, 'checkout', '-q', '--detach')
    await start()
    const detached = await service.createForIssue(project, forIssue(1))
    expect(detached).toMatchObject({ ok: false, reason: 'no-base' })
    expect(detached.ok === false && detached.message).toMatch(/no branch checked out.*detached/)
    expect(detached.ok === false && detached.message).toContain("project's + button")

    git(project, 'checkout', '-q', 'main')
    // inner/deep has no branch named main, and none checked out.
    git(deep, 'branch', '-m', 'main', 'other')
    git(deep, 'checkout', '-q', '--detach')
    const undecided = await service.createForIssue(project, forIssue(2))
    expect(undecided).toEqual({
      ok: false,
      reason: 'no-base',
      message:
        "Hoot cannot tell which branch to start inner/deep from: it has no branch named main, and no branch checked out. Open the New Worktree dialog with the project's + button instead, and pick the base branches under Advanced.",
    })

    expect(fs.existsSync(W)).toBe(false)
    expect(branches(project)).toEqual(['develop', 'main'])
    expect(branches(inner)).toEqual(['develop', 'main'])
    expect(branches(deep)).toEqual(['other'])
  })

  it("creates no issue's worktree in a project whose branch has no commits yet", async () => {
    const fresh = path.join(root, 'fresh')
    fs.mkdirSync(fresh)
    git(fresh, 'init', '-q', '-b', 'main')
    service.addProject(fresh)
    expect(await service.createForIssue(fresh, forIssue(1))).toEqual({
      ok: false,
      reason: 'no-base',
      message:
        "The branch checked out in the main worktree of fresh has no commits yet, so there is nothing to start the issue's branch from.",
    })
    expect(fs.existsSync(W)).toBe(false)
  })

  it("creates no issue's worktree in a project that is not a Git repository", async () => {
    const plain = path.join(root, 'plain')
    fs.mkdirSync(plain)
    service.addProject(plain)
    expect(await service.createForIssue(plain, forIssue(1))).toEqual({
      ok: false,
      reason: 'invalid',
      message: 'This project is not a Git repository, so it cannot have worktrees.',
    })
    expect(fs.readdirSync(plain)).toEqual([])
  })

  it("says what Git said, and leaves nothing behind, when Git cannot create an issue's worktree", async () => {
    fs.writeFileSync(path.join(project, '.git', 'refs', 'heads', 'issue-3.lock'), '')
    await start()
    const result = await service.createForIssue(project, forIssue(3))
    expect(result).toMatchObject({ ok: false, reason: 'failed' })
    expect(result.ok === false && result.message).toContain('issue-3.lock')
    for (const repository of [project, inner, deep]) {
      expect(linkedWorktrees(repository)).toEqual([])
      expect(branches(repository)).not.toContain('issue-3')
    }
    expect(fs.existsSync(path.join(W, 'project'))).toBe(false)
  })

  it("keeps an issue's worktree whose post-checkout hook fails, with the hook's output as a warning", async () => {
    fs.writeFileSync(
      path.join(project, '.git', 'hooks', 'post-checkout'),
      '#!/bin/sh\necho "hook says no" >&2\nexit 1\n',
      { mode: 0o755 },
    )
    await start()
    const result = await service.createForIssue(project, forIssue(4))
    expect(result).toMatchObject({ ok: true, branch: 'issue-4' })
    expect(result.ok && result.warning).toContain('hook says no')
    expect(linkedWorktrees(project)).toHaveLength(1)
  })

  it('reads the worktrees of a project again when asked to, and of none that is not in the list', async () => {
    await start()
    const changes: WorktreeInfo[][] = []
    service.on('changed', (_root, worktrees) => changes.push(worktrees))
    const added = path.join(W, 'project', 'added')
    git(project, 'worktree', 'add', '-q', '-b', 'added', added)
    expect(await service.read(project)).toMatchObject([{ path: added, branch: 'added' }])
    expect(changes).toMatchObject([[{ path: added }]])
    expect(await service.read(path.join(root, 'elsewhere'))).toBeNull()
  })

  it('removes the registrations of a missing worktree and its inner members, keeping branches', async () => {
    const gone = path.join(W, 'project', 'gone')
    git(project, 'worktree', 'add', '-q', '-b', 'beta', gone)
    git(inner, 'worktree', 'add', '-q', '-b', 'beta', path.join(gone, 'inner'))
    fs.rmSync(gone, { recursive: true })
    // Kept while a session of it is open, which removing it closes first.
    kept.open = [gone]
    let closed = 0
    await start()
    expect(
      await service.removeMissing(project, gone, async () => {
        closed++
        expect(linkedWorktrees(project)).toHaveLength(1)
      }),
    ).toEqual({ ok: true })
    expect(closed).toBe(1)
    expect(linkedWorktrees(project)).toEqual([])
    expect(linkedWorktrees(inner)).toEqual([])
    expect(branches(project)).toContain('beta')
    expect(branches(inner)).toContain('beta')
  })

  it('removes a missing worktree that is locked, and its locked inner members', async () => {
    const gone = path.join(W, 'project', 'gone')
    git(project, 'worktree', 'add', '-q', '-b', 'beta', gone)
    git(project, 'worktree', 'lock', '--reason', 'on usb', gone)
    git(inner, 'worktree', 'add', '-q', '-b', 'beta', path.join(gone, 'inner'))
    git(inner, 'worktree', 'lock', path.join(gone, 'inner'))
    fs.rmSync(gone, { recursive: true })
    await start()
    expect(await listed()).toMatchObject([{ path: gone, missing: true, locked: true }])
    expect(await service.removeMissing(project, gone)).toEqual({ ok: true })
    expect(linkedWorktrees(project)).toEqual([])
    expect(linkedWorktrees(inner)).toEqual([])
    expect(branches(project)).toContain('beta')
    expect(branches(inner)).toContain('beta')
  })

  it('deletes a worktree with the inner repositories there are, also right after it starts', async () => {
    await start()
    const created = await service.create({
      projectRoot: project,
      branch: 'feat/n',
      base: 'main',
      nested: [{ relativePath: 'inner', base: 'main' }],
    })
    if (!created.ok) throw new Error(created.message)
    const R = created.path

    // Hoot starts again, and lists the worktree before it has looked for inner repositories.
    service.dispose()
    service = makeService()
    service.addProject(project)
    expect((await listed()).map((worktree) => worktree.path)).toEqual([R])

    // A repository made in the project since then, with a worktree in the root, is one too.
    const later = makeRepository(path.join(project, 'later'))
    git(later, 'worktree', 'add', '-q', '-b', 'feat/n', path.join(R, 'later'))
    expect(await deleteWorktree(R)).toEqual({ ok: true, issueId: null, merged: false })
    for (const repository of [project, inner, later]) {
      expect(linkedWorktrees(repository)).toEqual([])
      expect(branches(repository)).not.toContain('feat/n')
    }
    expect(await deletedAside()).toEqual([null])
    expect(inFolder(path.join(W, 'project'))).toEqual([])
  })

  it('creates worktrees at their real path when the worktree directory is reached through a link', async () => {
    const elsewhere = path.join(root, 'elsewhere')
    fs.mkdirSync(elsewhere)
    fs.symlinkSync(elsewhere, path.join(home, '.hoot'))
    await start()
    expect((await service.previewPath(project, 'feat/l'))?.displayPath).toBe(
      path.join('~', '.hoot', 'worktrees', 'project', 'feat-l'),
    )
    const result = await service.create({
      projectRoot: project,
      branch: 'feat/l',
      base: 'main',
      nested: [{ relativePath: 'inner', base: 'main' }],
    })
    const R = path.join(elsewhere, 'worktrees', 'project', 'feat-l')
    expect(result).toEqual({ ok: true, path: R, warning: null })
    expect(linkedWorktrees(project)).toEqual([{ path: R, prunable: false }])
    expect(linkedWorktrees(inner)).toEqual([{ path: path.join(R, 'inner'), prunable: false }])
    expect((await listed()).map((worktree) => [worktree.path, worktree.innerMembers])).toEqual([
      [R, ['inner']],
    ])
  })

  it('lists the worktrees made before the worktree directory moved behind a link, and deletes them', async () => {
    await start()
    const before = await service.create({
      projectRoot: project,
      branch: 'feat/b',
      base: 'main',
      nested: [{ relativePath: 'inner', base: 'main' }],
    })
    if (!before.ok) throw new Error(before.message)
    const R = before.path
    service.dispose()

    // ~/.hoot moves to another disk, and a link to it takes its place: Git
    // still lists R by the path it was made with, through the link.
    const disk = path.join(root, 'disk')
    fs.mkdirSync(disk)
    fs.renameSync(path.join(home, '.hoot'), path.join(disk, '.hoot'))
    fs.symlinkSync(path.join(disk, '.hoot'), path.join(home, '.hoot'))
    expect(linkedWorktrees(project)).toEqual([{ path: R, prunable: false }])
    service = makeService()
    await start()
    const after = await service.create({
      projectRoot: project,
      branch: 'feat/a',
      base: 'main',
      nested: [],
    })
    if (!after.ok) throw new Error(after.message)
    const folder = path.join(disk, '.hoot', 'worktrees', 'project')
    expect(after.path).toBe(path.join(folder, 'feat-a'))
    expect((await listed()).map((worktree) => [worktree.path, worktree.innerMembers])).toEqual([
      [after.path, []],
      [R, ['inner']],
    ])
    expect(await service.currentWorktree(project, R)).toMatchObject({ path: R, missing: false })

    // By the paths Git lists its members with, through the link.
    expect(await deleteWorktree(R)).toEqual({ ok: true, issueId: null, merged: false })
    expect(linkedWorktrees(project)).toEqual([{ path: after.path, prunable: false }])
    expect(linkedWorktrees(inner)).toEqual([])
    expect(branches(project)).not.toContain('feat/b')
    expect(branches(inner)).not.toContain('feat/b')
    expect(await deletedAside()).toEqual([null])
    expect(inFolder(folder)).toEqual(['feat-a'])
  })

  it('keeps using a project folder moved behind a link', async () => {
    await start()
    const before = await service.create({
      projectRoot: project,
      branch: 'feat/b',
      base: 'main',
      nested: [{ relativePath: 'inner', base: 'main' }],
    })
    if (!before.ok) throw new Error(before.message)
    const R = before.path
    service.dispose()

    // Only this project's folder moves to another disk, and a link to it takes
    // its place: Git still lists R by the path it was made with.
    const folder = path.join(W, 'project')
    const moved = path.join(root, 'disk', 'project')
    fs.mkdirSync(path.dirname(moved))
    fs.renameSync(folder, moved)
    fs.symlinkSync(moved, folder)
    expect(linkedWorktrees(project)).toEqual([{ path: R, prunable: false }])
    service = makeService()
    await start()
    expect((await listed()).map((worktree) => [worktree.path, worktree.innerMembers])).toEqual([
      [R, ['inner']],
    ])
    expect(await service.currentWorktree(project, R)).toMatchObject({ path: R, missing: false })

    // New worktrees go to the same project folder.
    expect((await service.previewPath(project, 'feat/a'))?.displayPath).toBe(
      path.join('~', '.hoot', 'worktrees', 'project', 'feat-a'),
    )
    const after = await service.create({
      projectRoot: project,
      branch: 'feat/a',
      base: 'main',
      nested: [],
    })
    if (!after.ok) throw new Error(after.message)
    expect(after.path).toBe(path.join(moved, 'feat-a'))
    expect(fs.readdirSync(W)).toEqual(['project'])
    expect((await listed()).map((worktree) => worktree.path)).toEqual([after.path, R])
    expect(await deleteWorktree(R)).toEqual({ ok: true, issueId: null, merged: false })
    expect(linkedWorktrees(project)).toEqual([{ path: after.path, prunable: false }])
    expect(linkedWorktrees(inner)).toEqual([])
    expect(await deletedAside()).toEqual([null])
    expect(inFolder(moved)).toEqual(['feat-a'])
  })

  it('leaves the registration of a missing worktree alone when creating at its path fails', async () => {
    await start()
    const first = await service.create({
      projectRoot: project,
      branch: 'a/x',
      base: 'main',
      nested: [],
    })
    if (!first.ok) throw new Error(first.message)
    // Kept while a session of it is open.
    kept.open = [first.path]
    fs.rmSync(first.path, { recursive: true })
    // `a-x` is also the folder of `a/x`, whose worktree Git still registers there.
    const result = await service.create({
      projectRoot: project,
      branch: 'a-x',
      base: 'main',
      nested: [],
    })
    expect(result).toMatchObject({ ok: false, reason: 'failed' })
    expect(result.ok === false && result.message).toContain('missing but already registered')
    expect(linkedWorktrees(project)).toEqual([{ path: first.path, prunable: true }])
    expect(branches(project)).toContain('a/x')
    expect(branches(project)).not.toContain('a-x')
  })

  /** The events the service reports, in the order it reports them (see `beingDeleted`). */
  function reports(): Array<['removed', string[]] | ['changed', string[]]> {
    const events: Array<['removed', string[]] | ['changed', string[]]> = []
    service.on('removed', (_root, paths) => events.push(['removed', paths]))
    service.on('changed', (_root, worktrees) =>
      events.push([
        'changed',
        worktrees.map((worktree) =>
          worktree.deleting ? beingDeleted(worktree.path) : worktree.path,
        ),
      ]),
    )
    return events
  }

  async function named(name: string, nested: Array<{ relativePath: string; base: string }>) {
    const created = await service.createNamed({
      projectRoot: project,
      name,
      agentId: 'agent-1',
      base: 'main',
      nested,
    })
    if (!created.ok) throw new Error(created.message)
    return created.path
  }

  it('cleans up a worktree whose folder is gone as it reads them again, keeping its branches', async () => {
    await start()
    const R = await named('Gone soon', [{ relativePath: 'inner', base: 'main' }])
    const other = await named('Stays', [])
    kept.saved = [R]
    const events = reports()
    fs.rmSync(R, { recursive: true })
    service.refreshAll()
    await expect.poll(() => events.length).toBe(2)
    // What else Hoot keeps of it goes before the worktrees show without it.
    expect(events).toEqual([
      ['removed', [R]],
      ['changed', [other]],
    ])
    expect(linkedWorktrees(project).map((entry) => entry.path)).toEqual([other])
    expect(linkedWorktrees(inner)).toEqual([])
    expect(branches(project)).toContain('gone-soon')
    expect(branches(inner)).toContain('gone-soon')
    expect([...records.forProject(project).keys()]).toEqual([other])
  })

  it('cleans up a worktree removed outside Hoot, of which it keeps saved sessions', async () => {
    await start()
    const S = await named('Saved', [])
    kept.saved = [S]
    await service.read(project)
    const events = reports()
    git(project, 'worktree', 'remove', S)
    // Saved sessions Hoot keeps for a worktree whose record went already.
    records.remove(S)
    service.refreshAll()
    await expect.poll(() => events.length).toBe(2)
    expect(events).toEqual([
      ['removed', [S]],
      ['changed', []],
    ])
    expect(branches(project)).toContain('saved')
  })

  it('cleans up a worktree Git no longer lists, leaving its folder and everything in it as it is', async () => {
    await start()
    const R = await named('Kept files', [{ relativePath: 'inner', base: 'main' }])
    fs.writeFileSync(path.join(R, 'work.txt'), 'outer work\n')
    fs.writeFileSync(path.join(R, 'inner', 'work.txt'), 'inner work\n')
    const before = contents(R)
    const events = reports()
    // Its registration in the project repository is deleted outside Hoot.
    fs.rmSync(git(R, 'rev-parse', '--absolute-git-dir'), { recursive: true })
    service.refreshAll()
    await expect.poll(() => events.length).toBe(2)
    expect(events).toEqual([
      ['removed', [R]],
      ['changed', []],
    ])
    expect(contents(R)).toEqual(before)
    expect(linkedWorktrees(project)).toEqual([])
    expect(linkedWorktrees(inner)).toEqual([])
    expect(branches(project)).toContain('kept-files')
    expect(branches(inner)).toContain('kept-files')
    expect(records.forProject(project).size).toBe(0)
  })

  it('keeps a worktree that is gone while its sessions are open, and cleans it up once the last closes', async () => {
    await start()
    const R = await named('Busy', [])
    kept.open = [R]
    const events = reports()
    fs.rmSync(R, { recursive: true })
    service.refreshAll()
    await expect.poll(() => events.length).toBe(1)
    expect(events[0]).toEqual(['changed', [R]])
    expect(await listed()).toMatchObject([{ path: R, name: 'Busy', missing: true }])
    // A session that closes elsewhere changes nothing.
    service.sessionClosed(project, path.join(W, 'project', 'elsewhere'))
    await delay(300)
    expect(events).toHaveLength(1)

    kept.open = []
    service.sessionClosed(project, R)
    await expect.poll(() => events.length).toBe(3)
    expect(events.slice(1)).toEqual([
      ['removed', [R]],
      ['changed', []],
    ])
    expect(linkedWorktrees(project)).toEqual([])
  })

  it('keeps a locked worktree whose folder is gone, until it is removed', async () => {
    await start()
    const R = await named('Locked away', [{ relativePath: 'inner', base: 'main' }])
    git(project, 'worktree', 'lock', '--reason', 'on usb', R)
    fs.rmSync(R, { recursive: true })
    service.refreshAll()
    await expect
      .poll(async () => (await listed()).find((worktree) => worktree.path === R)?.missing)
      .toBe(true)
    expect(await listed()).toMatchObject([{ path: R, name: 'Locked away', locked: true }])
    expect(linkedWorktrees(project)).toEqual([{ path: R, prunable: false }])

    expect(await service.removeMissing(project, R)).toEqual({ ok: true })
    expect(linkedWorktrees(project)).toEqual([])
    expect(linkedWorktrees(inner)).toEqual([])
    expect(branches(project)).toContain('locked-away')
    expect(await listed()).toEqual([])
  })

  it('keeps the worktrees as they were, and cleans up none, while Git cannot list them', async () => {
    await start()
    const R = await named('Kept', [])
    const gone = await named('Gone meanwhile', [])
    const events = reports()
    fs.renameSync(path.join(project, '.git'), path.join(project, '.git-away'))
    service.refreshAll()
    await delay(500)
    expect(await listed()).toMatchObject([{ path: gone }, { path: R }])
    fs.renameSync(path.join(project, '.git-away'), path.join(project, '.git'))
    service.refreshAll()
    await delay(500)
    expect(events).toEqual([])
    expect(await listed()).toMatchObject([
      { path: gone, name: 'Gone meanwhile', missing: false },
      { path: R, name: 'Kept', missing: false },
    ])
    expect(records.forProject(project).size).toBe(2)
  })

  it('keeps the worktrees of a project folder behind a link that leads nowhere, until it leads somewhere again', async () => {
    await start()
    const before = await named('Before the link', [])
    const folder = path.join(W, 'project')
    const disk = path.join(root, 'disk', 'project')
    fs.mkdirSync(path.dirname(disk))
    fs.renameSync(folder, disk)
    fs.symlinkSync(disk, folder)
    const after = await named('After the link', [])
    expect(after).toBe(path.join(disk, 'after-the-link'))
    kept.saved = [before, after]
    const events = reports()

    // The disk is not connected.
    fs.renameSync(disk, `${disk}.away`)
    service.refreshAll()
    await expect.poll(() => events.length).toBe(1)
    expect(await listed()).toMatchObject([
      { path: after, name: 'After the link', missing: true },
      { path: before, name: 'Before the link', missing: true },
    ])
    expect(linkedWorktrees(project).map((entry) => entry.path)).toEqual(
      expect.arrayContaining([before, after]),
    )

    // It is connected again.
    fs.renameSync(`${disk}.away`, disk)
    service.refreshAll()
    await expect.poll(() => events.length).toBe(2)
    expect(await listed()).toMatchObject([
      { path: after, name: 'After the link', missing: false },
      { path: before, name: 'Before the link', missing: false },
    ])
    expect(events.every(([kind]) => kind === 'changed')).toBe(true)

    // The folder the link leads to is deleted, and the link stays: the same.
    fs.renameSync(disk, `${disk}.deleted`)
    service.refreshAll()
    await expect.poll(() => events.length).toBe(3)
    expect((await listed()).map((worktree) => worktree.missing)).toEqual([true, true])

    // One is removed meanwhile, and the other stays.
    expect(await service.removeMissing(project, before)).toEqual({ ok: true })
    expect(linkedWorktrees(project).map((entry) => entry.path)).toEqual([after])
    expect(await listed()).toMatchObject([{ path: after, missing: true }])
    expect(branches(project)).toContain('before-the-link')
    fs.renameSync(`${disk}.deleted`, disk)
    service.refreshAll()
    await expect
      .poll(async () => (await listed()).map((worktree) => [worktree.path, worktree.missing]))
      .toEqual([[after, false]])
    expect([...records.forProject(project).keys()]).toEqual([after])
  })

  it('cleans up nothing behind a link that leads nowhere, also once Git no longer lists its worktrees', async () => {
    await start()
    const folder = path.join(W, 'project')
    const disk = path.join(root, 'disk', 'project')
    fs.mkdirSync(path.dirname(disk))
    await service.read(project)
    fs.mkdirSync(folder, { recursive: true })
    fs.renameSync(folder, disk)
    fs.symlinkSync(disk, folder)
    const R = await named('On the disk', [])
    kept.saved = [R]
    const events = reports()
    fs.renameSync(disk, `${disk}.away`)
    // As `git gc` does, three months on.
    git(project, 'worktree', 'prune')
    expect(linkedWorktrees(project)).toEqual([])
    service.refreshAll()
    await expect.poll(() => events.length).toBe(1)
    await delay(300)
    expect(events).toEqual([['changed', []]])
    expect([...records.forProject(project).keys()]).toEqual([R])
  })

  it('keeps the worktrees made while the project folder led nowhere, once it leads somewhere again', async () => {
    await start()
    const before = await named('Before the link', [{ relativePath: 'inner', base: 'main' }])
    const folder = path.join(W, 'project')
    const disk = path.join(root, 'disk', 'project')
    fs.mkdirSync(path.dirname(disk))
    fs.renameSync(folder, disk)
    fs.symlinkSync(disk, folder)
    // The disk is not connected: a worktree made meanwhile goes to another folder.
    fs.renameSync(disk, `${disk}.away`)
    await service.read(project)
    const meanwhile = await named('Made meanwhile', [{ relativePath: 'inner', base: 'main' }])
    expect(meanwhile).toBe(path.join(W, 'project-2', 'made-meanwhile'))
    fs.writeFileSync(path.join(meanwhile, 'work.txt'), 'work\n')
    kept.saved = [before, meanwhile]
    const events = reports()

    // It is connected again.
    fs.renameSync(`${disk}.away`, disk)
    service.refreshAll()
    await expect
      .poll(async () => (await listed()).map((worktree) => [worktree.path, worktree.missing]))
      .toEqual([
        [meanwhile, false],
        [before, false],
      ])
    await delay(300)
    expect(events.every(([kind]) => kind === 'changed')).toBe(true)
    expect(await listed()).toMatchObject([{ name: 'Made meanwhile' }, { name: 'Before the link' }])
    expect(linkedWorktrees(project).map((entry) => entry.path)).toEqual(
      expect.arrayContaining([before, meanwhile]),
    )
    expect(linkedWorktrees(inner).map((entry) => entry.path)).toEqual(
      expect.arrayContaining([path.join(meanwhile, 'inner')]),
    )
    expect(git(meanwhile, 'status', '--short')).toContain('work.txt')
    expect([...records.forProject(project).keys()].toSorted()).toEqual(
      [before, meanwhile].toSorted(),
    )
    // New worktrees go to the first folder again.
    expect(path.dirname(await named('Made after', []))).toBe(await fs.promises.realpath(folder))
  })

  it('removes a worktree Git no longer lists while Hoot keeps something of it, and none of another', async () => {
    await start()
    const R = await named('Unlisted', [])
    // Kept while a session of it is open, which removing it closes first.
    kept.open = [R]
    const before = contents(R)
    fs.rmSync(git(R, 'rev-parse', '--absolute-git-dir'), { recursive: true })
    await service.read(project)
    expect(await listed()).toEqual([])
    expect(records.forProject(project).has(R)).toBe(true)
    let closed = false
    expect(
      await service.removeMissing(project, R, async () => {
        closed = true
      }),
    ).toEqual({ ok: true })
    expect(closed).toBe(true)
    expect(records.forProject(project).size).toBe(0)
    expect(contents(R)).toEqual(before)
  })

  it('lists the submodules of the base branches that would be left empty', async () => {
    const source = makeRepository(path.join(root, 'module-source'))
    git(inner, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', source, 'lib/mod')
    git(inner, 'commit', '-q', '-m', 'submodule')
    await start()
    expect(
      await service.submodules(project, [
        { relativePath: '', base: 'main' },
        { relativePath: 'inner', base: 'main' },
      ]),
    ).toEqual(['inner/lib/mod'])
    expect(await service.submodules(project, [{ relativePath: 'inner', base: 'develop' }])).toEqual(
      [],
    )
  })

  /**
   * A worktree named Feature X, on the branch feature-x, with a member in
   * inner, whose members each have a commit main does not have.
   */
  async function worktreeToMerge(): Promise<string> {
    await start()
    const created = await service.createNamed({
      projectRoot: project,
      name: 'Feature X',
      agentId: 'agent-1',
      base: 'main',
      nested: [{ relativePath: 'inner', base: 'main' }],
    })
    if (!created.ok) throw new Error(created.message)
    for (const member of [created.path, path.join(created.path, 'inner')]) {
      fs.writeFileSync(path.join(member, 'work.txt'), 'work\n')
      git(member, 'add', '.')
      git(member, 'commit', '-q', '-m', 'work')
    }
    return created.path
  }

  /** Why no merge session can start for the worktree now; `null` when one can. */
  async function mergeRefused(worktreePath: string): Promise<string | null> {
    const planned = await service.planMerge(project, worktreePath)
    return planned.ok ? null : planned.message
  }

  /** Why the worktree cannot be deleted now, even discarding its work; `null` when it was deleted. */
  async function deletionRefused(worktreePath: string): Promise<string | null> {
    const deleted = await deleteWorktree(worktreePath, { discard: true })
    return deleted.ok ? null : deleted.reason === 'failed' ? deleted.message : deleted.reason
  }

  it('lists the files of the project folder and of a worktree, in their inner repositories too', async () => {
    const R = await worktreeToMerge()
    fs.writeFileSync(path.join(inner, 'new.txt'), 'x\n')
    const own = await service.listing(project, null)
    expect(own.files.toSorted()).toEqual([
      '.gitignore',
      'README.md',
      'inner/.gitignore',
      'inner/README.md',
      'inner/deep/README.md',
      'inner/new.txt',
    ])
    // Not committed yet, there; in a worktree, what a merge would bring in.
    expect(own.changed).toEqual(['inner/new.txt'])
    const listing = await service.listing(project, R)
    expect(listing.files.toSorted()).toEqual([
      '.gitignore',
      'README.md',
      'inner/.gitignore',
      'inner/README.md',
      'inner/work.txt',
      'work.txt',
    ])
    expect(listing.changed.toSorted()).toEqual(['inner/work.txt', 'work.txt'])

    const none = { files: [], changed: [] }
    expect(await service.listing('/elsewhere', null)).toEqual(none)
    expect(await service.listing(project, path.join(root, 'elsewhere'))).toEqual(none)
  })

  it('plans a merge: the branch of each repository of the worktree, into the one checked out in the project folder', async () => {
    const R = await worktreeToMerge()
    const plan = {
      worktreeName: 'Feature X',
      worktreePath: R,
      repositories: [
        { path: project, branch: 'feature-x', into: 'main' },
        { path: inner, branch: 'feature-x', into: 'main' },
      ],
    }
    expect(await service.planMerge(project, R)).toEqual({ ok: true, plan })
    // Merged already in every repository: the agent says so.
    git(project, 'merge', '-q', '--no-edit', 'feature-x')
    git(inner, 'merge', '-q', '--no-edit', 'feature-x')
    expect(await service.planMerge(project, R)).toEqual({ ok: true, plan })
  })

  it('plans a merge whatever stands in its way, which the agent looks at, naming no branch for a HEAD on none', async () => {
    const R = await worktreeToMerge()
    // Uncommitted changes on both sides.
    fs.appendFileSync(path.join(project, 'README.md'), 'more\n')
    fs.writeFileSync(path.join(R, 'inner', 'new.txt'), 'x\n')
    // A rebase stopped in the middle, in a repository the worktree has no member of.
    fs.writeFileSync(path.join(deep, 'second.txt'), 'x\n')
    git(deep, 'add', '.')
    git(deep, 'commit', '-q', '-m', 'second')
    expect(() => git(deep, 'rebase', '--exec', 'false', 'HEAD~1')).toThrow('Command failed')
    // A lock, and HEADs on no branch in the worktree and in the project folder.
    git(project, 'worktree', 'lock', '--reason', 'kept', R)
    git(R, 'checkout', '-q', '--detach')
    git(inner, 'checkout', '-q', '--detach')
    expect(await service.planMerge(project, R)).toEqual({
      ok: true,
      plan: {
        worktreeName: 'Feature X',
        worktreePath: R,
        repositories: [
          { path: project, branch: null, into: 'main' },
          { path: inner, branch: 'feature-x', into: null },
        ],
      },
    })
  })

  it('tells the issue of a worktree it deletes: the one it was made for, or the one its branch was named after', async () => {
    await start()
    const created = await service.createForIssue(project, forIssue(5, 'fix/login-error'))
    if (!created.ok) throw new Error(created.message)
    expect(await deleteWorktree(created.path)).toMatchObject({ ok: true, issueId: 5 })
    // Made by an earlier Hoot, which recorded no issue for it.
    const earlier = path.join(W, 'project', 'issue-7-2')
    git(project, 'worktree', 'add', '-q', '-b', 'issue-7-2', earlier)
    expect(await deleteWorktree(earlier)).toMatchObject({ ok: true, issueId: 7 })
  })

  it("names the worktree of an issue after the issue's title as it is now, in the plan of its merge", async () => {
    await start()
    const created = await service.createForIssue(project, forIssue(5, 'fix/login-error'))
    if (!created.ok) throw new Error(created.message)
    titles.set(5, 'Fix the login error')
    expect(await service.planMerge(project, created.path)).toMatchObject({
      plan: { worktreeName: 'Fix the login error' },
    })
    titles.set(5, 'Fix the login error on Safari')
    expect(await service.planMerge(project, created.path)).toMatchObject({
      plan: { worktreeName: 'Fix the login error on Safari' },
    })
    // Without the issue, it goes by its branch again.
    titles.delete(5)
    expect(await service.planMerge(project, created.path)).toMatchObject({
      plan: { worktreeName: 'fix/login-error' },
    })
  })

  it('plans no merge when the project folder, the worktree or its folder is gone', async () => {
    const R = await worktreeToMerge()
    expect(await service.planMerge('/elsewhere', R)).toEqual({
      ok: false,
      message: 'The project is not in the list.',
    })
    fs.renameSync(project, `${project}-moved`)
    expect(await mergeRefused(R)).toBe(`The project folder is missing: ${project}`)
    fs.renameSync(`${project}-moved`, project)
    // Gone, the worktree is cleaned up as it is read, and its folder is missing still.
    fs.renameSync(R, `${R}-moved`)
    expect(await mergeRefused(R)).toBe(`The folder of the worktree is missing: ${R}`)
    fs.renameSync(`${R}-moved`, R)
    expect(await mergeRefused(R)).toBe(`The worktree no longer exists: ${R}`)
  })

  /** Merges what the worktree's members committed into what the project folder has checked out. */
  function mergeWorktree(): void {
    git(project, 'merge', '-q', '--no-edit', 'feature-x')
    git(inner, 'merge', '-q', '--no-edit', 'feature-x')
  }

  /** Whether deleting the worktree now would lose work, as the service tells it. */
  async function losesWork(worktreePath: string): Promise<boolean> {
    const losses = await service.losses(project, worktreePath)
    if (!losses.ok) throw new Error(losses.message)
    return losses.losesWork
  }

  it('tells what deleting a worktree would lose: changes not committed, and commits not in what the project folder has checked out', async () => {
    const R = await worktreeToMerge()
    expect(await losesWork(R)).toBe(true)
    mergeWorktree()
    expect(await losesWork(R)).toBe(false)

    // A file Git ignores is not work, nor is a lock.
    fs.mkdirSync(path.join(R, 'inner', 'deep'))
    fs.writeFileSync(path.join(R, 'inner', 'deep', 'built.txt'), 'x\n')
    git(project, 'worktree', 'lock', '--reason', 'kept', R)
    expect(await losesWork(R)).toBe(false)
    // Changes not committed in any member are, untracked, modified or staged.
    fs.writeFileSync(path.join(R, 'inner', 'new.txt'), 'x\n')
    expect(await losesWork(R)).toBe(true)
    fs.rmSync(path.join(R, 'inner', 'new.txt'))
    fs.appendFileSync(path.join(R, 'README.md'), 'more\n')
    expect(await losesWork(R)).toBe(true)
    git(R, 'add', 'README.md')
    expect(await losesWork(R)).toBe(true)
    git(R, 'commit', '-q', '-m', 'more')
    // Committed but not merged.
    expect(await losesWork(R)).toBe(true)

    // Merged as a squash, what it changed is in the project folder all the same.
    git(project, 'merge', '-q', '--squash', 'feature-x')
    git(project, 'commit', '-q', '-m', 'squashed')
    expect(await losesWork(R)).toBe(false)

    // A member on no branch, by what it has checked out.
    git(path.join(R, 'inner'), 'checkout', '-q', '--detach')
    expect(await losesWork(R)).toBe(false)
    fs.writeFileSync(path.join(R, 'inner', 'detached.txt'), 'x\n')
    git(path.join(R, 'inner'), 'add', '.')
    git(path.join(R, 'inner'), 'commit', '-q', '-m', 'detached')
    expect(await losesWork(R)).toBe(true)
    git(inner, 'merge', '-q', '--no-edit', git(path.join(R, 'inner'), 'rev-parse', 'HEAD'))
    expect(await losesWork(R)).toBe(false)

    // Against what the project folder has checked out now.
    git(project, 'checkout', '-q', 'develop')
    expect(await losesWork(R)).toBe(true)
  })

  /** Whether the work of the worktree is merged now, as reading its changes tells it. */
  async function isMerged(worktreePath: string): Promise<boolean> {
    const changes = await service.changes(project, worktreePath)
    if (!changes.ok) throw new Error(changes.message)
    return changes.merged
  }

  it('tells the work of a worktree merged once what was committed in it is, in each of its repositories, until it has more', async () => {
    const R = await worktreeToMerge()
    expect(await isMerged(R)).toBe(false)
    git(project, 'merge', '-q', '--no-edit', 'feature-x')
    expect(await isMerged(R)).toBe(false)
    git(inner, 'merge', '-q', '--no-edit', 'feature-x')
    expect(await isMerged(R)).toBe(true)

    // More that is not committed, then not merged, then merged as a squash,
    // after which it still differs from where it parted.
    fs.writeFileSync(path.join(R, 'inner', 'more.txt'), 'x\n')
    expect(await isMerged(R)).toBe(false)
    commitIn(path.join(R, 'inner'), 'more.txt')
    expect(await isMerged(R)).toBe(false)
    git(inner, 'merge', '-q', '--squash', 'feature-x')
    git(inner, 'commit', '-q', '-m', 'squashed')
    expect(await service.changes(project, R)).toMatchObject({
      merged: true,
      files: [{ path: 'inner/more.txt' }],
    })

    // By what is checked out now, before the worktrees are listed again.
    git(R, 'checkout', '-q', '-b', 'feature-y')
    commitIn(R, 'other.txt')
    expect((await listed())[0]?.branch).toBe('feature-x')
    expect(await isMerged(R)).toBe(false)
    git(project, 'merge', '-q', '--no-edit', 'feature-y')
    expect(await isMerged(R)).toBe(true)
  })

  it('tells no work merged of a worktree nothing was committed in, also once it caught up with the project folder', async () => {
    await start()
    const R = await named('Feature X', [{ relativePath: 'inner', base: 'main' }])
    expect(await isMerged(R)).toBe(false)
    fs.writeFileSync(path.join(R, 'new.txt'), 'x\n')
    expect(await isMerged(R)).toBe(false)
    fs.rmSync(path.join(R, 'new.txt'))
    commitIn(project, 'first.txt')
    git(R, 'merge', '-q', '--ff-only', 'main')
    commitIn(project, 'second.txt')
    git(R, 'rebase', '-q', 'main')
    expect(git(R, 'rev-parse', 'HEAD')).toBe(git(project, 'rev-parse', 'HEAD'))
    expect(await isMerged(R)).toBe(false)
    expect(await deleteWorktree(R)).toMatchObject({ ok: true, merged: false })
  })

  it('deletes a worktree that would lose no work, with the branch of each of its repositories', async () => {
    const R = await worktreeToMerge()
    mergeWorktree()
    const events = reports()
    let closed = 0
    expect(await deleteWorktree(R, { closeSessions: async () => void closed++ })).toEqual({
      ok: true,
      issueId: null,
      merged: true,
    })
    expect(closed).toBe(1)
    expect(linkedWorktrees(project)).toEqual([])
    expect(linkedWorktrees(inner)).toEqual([])
    expect(branches(project)).not.toContain('feature-x')
    expect(branches(inner)).not.toContain('feature-x')
    expect([...records.forProject(project).keys()]).toEqual([])
    // Listed as being deleted until it is gone, before which what else Hoot
    // keeps of it goes.
    expect(events).toEqual([
      ['changed', [beingDeleted(R)]],
      ['removed', [R]],
      ['changed', []],
    ])
    expect(await listed()).toEqual([])
    // Its folder, moved aside, goes in the background.
    expect(fs.existsSync(R)).toBe(false)
    expect(await deletedAside()).toEqual([null])
    expect(inFolder(path.join(W, 'project'))).toEqual([])
  })

  it('deletes no worktree that would lose work, unless its work is to be discarded, also a locked one', async () => {
    const R = await worktreeToMerge()
    fs.writeFileSync(path.join(R, 'inner', 'new.txt'), 'x\n')
    git(project, 'worktree', 'lock', '--reason', 'kept', R)
    await service.read(project)
    const events = reports()
    let closed = 0
    const closeSessions = async () => void closed++
    expect(await deleteWorktree(R, { closeSessions })).toEqual({ ok: false, reason: 'loses-work' })
    // Nothing changed, and its sessions stay.
    expect(closed).toBe(0)
    expect(events).toEqual([])
    expect((await listed()).map((worktree) => worktree.path)).toEqual([R])
    expect(fs.existsSync(path.join(R, 'inner', 'new.txt'))).toBe(true)
    expect(branches(project)).toContain('feature-x')

    expect(await deleteWorktree(R, { discard: true, closeSessions })).toEqual({
      ok: true,
      issueId: null,
      merged: false,
    })
    expect(closed).toBe(1)
    expect(linkedWorktrees(project)).toEqual([])
    expect(linkedWorktrees(inner)).toEqual([])
    expect(branches(project)).not.toContain('feature-x')
    expect(branches(inner)).not.toContain('feature-x')
    expect(await deletedAside()).toEqual([null])
    expect(fs.existsSync(R)).toBe(false)
  })

  it('lists a worktree as being deleted, as it was, while its sessions close, and does nothing else with it', async () => {
    const R = await worktreeToMerge()
    const [before] = await listed()
    const events = reports()
    const closed = Promise.withResolvers<void>()
    const deleting = deleteWorktree(R, { discard: true, closeSessions: () => closed.promise })
    await expect.poll(() => events).toEqual([['changed', [beingDeleted(R)]]])
    // Whole still, and listed so also when they are read again meanwhile, even
    // with its folder gone, which is Hoot's doing.
    expect(fs.existsSync(path.join(R, 'inner', 'work.txt'))).toBe(true)
    expect(await service.read(project)).toEqual([{ ...before, deleting: true }])
    fs.renameSync(R, `${R}-aside`)
    expect(await service.read(project)).toEqual([{ ...before, deleting: true }])
    fs.renameSync(`${R}-aside`, R)
    // No session starts in it, and it is not merged, read, removed or deleted
    // once more meanwhile.
    expect(await service.currentWorktree(project, R)).toBeNull()
    expect(await mergeRefused(R)).toBe(`The worktree no longer exists: ${R}`)
    expect(await service.changes(project, R)).toEqual({
      ok: false,
      message: `The worktree no longer exists: ${R}`,
    })
    expect(await service.listing(project, R)).toEqual({ files: [], changed: [] })
    expect(await service.removeMissing(project, R)).toEqual({
      ok: false,
      message: 'The worktree is being deleted.',
    })
    expect(await deleteWorktree(R, { discard: true })).toEqual({ ok: false, reason: 'busy' })
    closed.resolve()
    expect(await deleting).toEqual({ ok: true, issueId: null, merged: false })
    expect(fs.existsSync(R)).toBe(false)
    expect(linkedWorktrees(project)).toEqual([])
    expect(await listed()).toEqual([])
  })

  it.skipIf(process.platform === 'win32')(
    'leaves a worktree as it was when its folder cannot be moved aside',
    async () => {
      const R = await worktreeToMerge()
      const events = reports()
      // As a program that works in it on Windows keeps it from being moved.
      fs.chmodSync(path.dirname(R), 0o555)
      try {
        const deleted = await deleteWorktree(R, { discard: true })
        expect(deleted).toMatchObject({ ok: false, reason: 'failed' })
        expect(deleted.ok === false && deleted.reason === 'failed' && deleted.message).toContain(
          `Could not delete ${R}: `,
        )
      } finally {
        fs.chmodSync(path.dirname(R), 0o755)
      }
      // It is not being deleted any more, and whole, with its branches.
      expect(events).toEqual([
        ['changed', [beingDeleted(R)]],
        ['changed', [R]],
      ])
      expect(linkedWorktrees(project)).toEqual([{ path: R, prunable: false }])
      expect(linkedWorktrees(inner)).toEqual([{ path: path.join(R, 'inner'), prunable: false }])
      expect(fs.existsSync(path.join(R, 'inner', 'work.txt'))).toBe(true)
      expect(branches(project)).toContain('feature-x')
      expect(deletions).toEqual([])
    },
    20_000,
  )

  it('deletes a worktree whose branch it cannot delete, and warns of the branch', async () => {
    const R = await worktreeToMerge()
    mergeWorktree()
    // Git cannot change a branch another program is changing.
    const lock = path.join(project, '.git', 'refs', 'heads', 'feature-x.lock')
    fs.writeFileSync(lock, '')
    const deleted = await deleteWorktree(R)
    fs.rmSync(lock)
    expect(deleted).toMatchObject({ ok: true, issueId: null, merged: true })
    expect(deleted.ok && deleted.warning).toContain(
      'Could not delete the branch feature-x in project: ',
    )
    expect(linkedWorktrees(project)).toEqual([])
    expect(branches(project)).toContain('feature-x')
    expect(branches(inner)).not.toContain('feature-x')
  })

  it("deletes the folders of a project's deleted worktrees that were left aside, as it starts on the project", async () => {
    await start()
    const R = await named('Kept', [])
    service.dispose()
    // As a Hoot that quit while it deleted a worktree leaves it.
    const aside = path.join(path.dirname(R), `${DELETING_PREFIX}0123456789ab`)
    fs.mkdirSync(path.join(aside, 'node_modules', 'x'), { recursive: true })
    fs.writeFileSync(path.join(aside, 'node_modules', 'x', 'index.js'), '\n')
    service = makeService()
    service.addProject(project)
    await expect.poll(() => deletions.length).toBe(1)
    expect(await deletedAside()).toEqual([null])
    expect(inFolder(path.dirname(R))).toEqual(['kept'])
  })

  it('tells nothing and deletes nothing when the project folder, the worktree or its folder is gone', async () => {
    const R = await worktreeToMerge()
    expect(await service.losses('/elsewhere', R)).toEqual({
      ok: false,
      message: 'The project is not in the list.',
    })
    expect(
      await service.delete('/elsewhere', R, { discard: true, closeSessions: async () => {} }),
    ).toEqual({
      ok: false,
      reason: 'failed',
      message: 'The project is not in the list.',
    })
    fs.renameSync(project, `${project}-moved`)
    expect(await service.losses(project, R)).toEqual({
      ok: false,
      message: `The project folder is missing: ${project}`,
    })
    expect(await deletionRefused(R)).toBe(`The project folder is missing: ${project}`)
    fs.renameSync(`${project}-moved`, project)
    // Gone, the worktree is cleaned up as it is read, and its folder is missing still.
    fs.renameSync(R, `${R}-moved`)
    expect(await deletionRefused(R)).toBe(`The folder of the worktree is missing: ${R}`)
    fs.renameSync(`${R}-moved`, R)
    expect(await deletionRefused(R)).toBe(`The worktree no longer exists: ${R}`)
    expect(fs.existsSync(path.join(R, 'inner', 'work.txt'))).toBe(true)
    expect(deletions).toEqual([])
  })

  it('creates a named worktree for a scheduled task from the current main branch and inner repositories', async () => {
    await start()
    const created = await service.createForScheduledTask(project, 'Sync upstream mirror')
    expect(created).toMatchObject({
      ok: true,
      name: 'Sync upstream mirror',
      branch: 'sync-upstream-mirror',
      warning: null,
    })
    if (!created.ok) throw new Error(created.message)
    expect(await lastRead()).toEqual([[created.path, false, ['inner', 'inner/deep']]])
    expect(records.forProject(project).get(created.path)?.name).toBe('Sync upstream mirror')
  })
})
