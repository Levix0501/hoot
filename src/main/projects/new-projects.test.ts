import { once } from 'node:events'
import fs from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { messages } from '../../shared/i18n/messages'
import type { ProjectSource } from '../../shared/new-projects'
import { removeTestFolder } from '../test-support'
import type { GitContext } from '../worktrees/repositories'
import { git, makeRepository, makeSandbox } from '../worktrees/test-support'
import { NewProjects } from './new-projects'

let root: string
let home: string
let code: string
let context: GitContext
let gitContext: () => Promise<GitContext>
let listed: string[]
let projects: NewProjects
const servers: http.Server[] = []

beforeEach(() => {
  ;({ root, home, context } = makeSandbox('hoot-new-projects-'))
  code = path.join(home, 'code')
  fs.mkdirSync(code)
  gitContext = async () => context
  listed = []
  projects = new NewProjects({
    gitContext: () => gitContext(),
    home,
    personalFolders: () => [home],
    projectRoots: () => listed,
  })
})

afterEach(async () => {
  await projects.cancel()
  for (const server of servers.splice(0)) {
    server.closeAllConnections()
    server.close()
  }
  await removeTestFolder(root)
})

const withoutGit = () => {
  gitContext = () => Promise.reject(new Error('Git is not installed.'))
}

/** A repository as a server has it, by its address. */
function served(name: string, commits = true): string {
  const bare = path.join(root, 'server', `${name}.git`)
  if (commits) {
    const work = makeRepository(path.join(root, 'work', name))
    git(root, 'clone', '-q', '--bare', work, bare)
  } else {
    git(root, 'init', '-q', '--bare', '-b', 'main', bare)
  }
  return pathToFileURL(bare).href
}

/** The address of a repository on a web server that answers with `status`, or never does. */
async function onWebServer(
  status: number | null,
): Promise<{ address: string; asked: Promise<unknown> }> {
  const server = http.createServer((_request, response) => {
    if (status !== null) response.writeHead(status, { 'www-authenticate': 'Basic' }).end()
  })
  servers.push(server)
  const asked = once(server, 'request')
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address() as AddressInfo
  return { address: `http://127.0.0.1:${port}/owner/repo.git`, asked }
}

const cloneOf = (address: string, parent: string | null = code): ProjectSource => ({
  kind: 'repository',
  address,
  parent,
})
const make = (source: ProjectSource, onProgress: (percent: number) => void = () => {}) =>
  projects.make(source, onProgress)
/** Where a repository would be cloned to. */
const folderOf = async (address = 'owner/repo', parent: string | null = null) => {
  const { parent: folder, name } = await projects.cloneFolder(address, parent)
  return name === null ? folder : path.join(folder, name)
}
const commits = (repository: string) => git(repository, 'log', '--format=%s').split('\n')

describe('a folder chosen for a new project', () => {
  it('makes a project of its own, or of the repository it is in', async () => {
    const plain = path.join(code, 'plain')
    fs.mkdirSync(plain)
    const shownParent = path.join('~', 'code') + path.sep
    expect(await projects.chosen(plain)).toEqual({
      kind: 'chosen',
      path: plain,
      shownParent,
      name: 'plain',
    })

    const repo = makeRepository(path.join(code, 'repo'))
    fs.mkdirSync(path.join(repo, 'src'))
    expect(await projects.chosen(path.join(repo, 'src'))).toEqual({
      kind: 'chosen',
      path: repo,
      shownParent,
      name: 'repo',
    })
  })

  it('makes none where there is none to open, or a bare repository', async () => {
    const bare = path.join(root, 'bare.git')
    git(root, 'init', '-q', '--bare', bare)
    expect(await projects.chosen(bare)).toEqual({
      kind: 'error',
      message: messages().projects.bare,
    })
    expect(await projects.chosen(path.join(root, 'gone'))).toMatchObject({ kind: 'error' })
    withoutGit()
    expect(await projects.chosen(path.join(root, 'gone'))).toMatchObject({ kind: 'error' })
  })

  it('makes one without Git too', async () => {
    withoutGit()
    const plain = path.join(code, 'plain')
    fs.mkdirSync(plain)
    expect(await projects.chosen(plain)).toMatchObject({ kind: 'chosen', path: plain })
    expect(await make({ kind: 'folder', path: plain })).toEqual({ ok: true, root: plain })
    expect(fs.readdirSync(plain)).toEqual([])
  })

  it('is made ready for worktrees, and a project also where it is not', async () => {
    const plain = path.join(code, 'plain')
    fs.mkdirSync(plain)
    expect(await make({ kind: 'folder', path: plain })).toEqual({ ok: true, root: plain })
    expect(commits(plain)).toEqual(['Initial commit'])

    expect(await make({ kind: 'folder', path: home })).toEqual({ ok: true, root: home })
    expect(fs.existsSync(path.join(home, '.git'))).toBe(false)
  })

  it('is made ready once, also when asked for twice at once', async () => {
    const plain = path.join(code, 'plain')
    fs.mkdirSync(plain)
    const prepared = await Promise.all([projects.prepare(plain), projects.prepare(plain)])
    expect(prepared).toEqual([{ ok: true }, { ok: true }])
    expect(commits(plain)).toEqual(['Initial commit'])

    withoutGit()
    expect(await projects.prepare(plain)).toEqual({ ok: false, message: 'Git is not installed.' })
  })
})

describe('where a repository is cloned to', () => {
  it('is the folder most projects are in, the last one of several, and the home folder without any', async () => {
    expect(await folderOf()).toBe(path.join(home, 'repo'))

    const work = path.join(root, 'work')
    fs.mkdirSync(path.join(work, 'outer'), { recursive: true })
    listed = [path.join(code, 'a'), path.join(work, 'outer')]
    expect(await folderOf()).toBe(path.join(work, 'repo'))
    listed = [path.join(work, 'outer'), path.join(code, 'a')]
    expect(await folderOf()).toBe(path.join(code, 'repo'))
    listed = [path.join(work, 'outer'), path.join(work, 'b'), path.join(code, 'a')]
    expect(await folderOf()).toBe(path.join(work, 'repo'))

    // Not a folder in a project, nor one that is gone.
    listed = [
      path.join(code, 'a'),
      path.join(work, 'outer'),
      ...['x', 'y'].flatMap((name) => [
        path.join(work, 'outer', name),
        path.join(root, 'gone', name),
      ]),
    ]
    expect(await folderOf()).toBe(path.join(work, 'repo'))
  })

  it('is the folder picked for it, by a name not taken there, once the address has one', async () => {
    expect(await projects.cloneFolder('', code)).toEqual({
      parent: code,
      shownParent: path.join('~', 'code') + path.sep,
      name: null,
    })
    expect(await folderOf('https://github.com/owner/repo.git', code)).toBe(path.join(code, 'repo'))
    fs.mkdirSync(path.join(code, 'repo'))
    fs.writeFileSync(path.join(code, 'repo-2'), '')
    expect(await folderOf('owner/repo', code)).toBe(path.join(code, 'repo-3'))
    // Nothing was made by asking.
    expect(fs.readdirSync(code).toSorted()).toEqual(['repo', 'repo-2'])
  })
})

describe('a repository cloned for a new project', () => {
  it('is cloned into a new folder, telling how far along it is', async () => {
    const address = served('repo')
    const heard: number[] = []
    expect(await make(cloneOf(address), (percent) => heard.push(percent))).toEqual({
      ok: true,
      root: path.join(code, 'repo'),
    })
    expect(fs.readFileSync(path.join(code, 'repo', 'README.md'), 'utf8')).toBe('repo\n')
    // It has commits: Hoot adds nothing.
    expect(commits(path.join(code, 'repo'))).toEqual(['initial'])
    expect(git(path.join(code, 'repo'), 'status', '--porcelain')).toBe('')
    expect(heard.length).toBeGreaterThan(1)
    expect(heard).toEqual([...new Set(heard)].toSorted((a, b) => a - b))
    expect(heard.at(-1)).toBeLessThanOrEqual(100)

    // Another time, beside it; and by default where the projects are.
    listed = [path.join(code, 'repo')]
    expect(await make(cloneOf(address, null))).toEqual({
      ok: true,
      root: path.join(code, 'repo-2'),
    })
  })

  it('gets its first commit when it has none', async () => {
    expect(await make(cloneOf(served('empty', false)))).toEqual({
      ok: true,
      root: path.join(code, 'empty'),
    })
    expect(commits(path.join(code, 'empty'))).toEqual(['Initial commit'])
    expect(git(path.join(code, 'empty'), 'branch', '--show-current')).toBe('main')
  })

  it('leaves nothing behind when it cannot be cloned, and says why', async () => {
    const noAccess = { ok: false, message: messages().projects.new.noAccess }
    expect(await make(cloneOf((await onWebServer(404)).address))).toEqual(noAccess)
    // A private one, which Git is not let ask a password for.
    expect(await make(cloneOf((await onWebServer(401)).address))).toEqual(noAccess)

    const gone = pathToFileURL(path.join(root, 'server', 'gone.git')).href
    expect(await make(cloneOf(gone))).toEqual(noAccess)
    // Anything else in the words of Git, or of what it ran, alone.
    const ssh = 'sh -c "echo Host key verification failed. >&2; exit 255"'
    context = { ...context, env: { ...context.env, GIT_SSH_COMMAND: ssh, GIT_SSH_VARIANT: 'ssh' } }
    expect(await make(cloneOf('git@example.com:owner/repo.git'))).toEqual({
      ok: false,
      message: 'Host key verification failed.',
    })
    expect(fs.readdirSync(code)).toEqual([])

    expect(await make(cloneOf('no address'))).toMatchObject({ ok: false })
    expect(await make(cloneOf(served('repo'), path.join(root, 'nowhere')))).toMatchObject({
      ok: false,
      message: expect.stringContaining('nowhere'),
    })
    withoutGit()
    expect(await make(cloneOf('owner/repo'))).toEqual({
      ok: false,
      message: 'Git is not installed.',
    })
    expect(fs.readdirSync(code)).toEqual([])
  })

  it('stops once it is cancelled, and leaves nothing behind', async () => {
    const { address, asked } = await onWebServer(null)
    const making = make(cloneOf(address))
    await asked
    expect(fs.readdirSync(code)).toEqual(['repo'])
    await projects.cancel()
    expect(fs.readdirSync(code)).toEqual([])
    expect(await making).toEqual({ ok: false, message: null })
    // Another can be cloned after it.
    expect(await make(cloneOf(served('repo')))).toMatchObject({ ok: true })
  })
})
