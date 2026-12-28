import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import * as pty from 'node-pty'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { removeTestFolder } from '../test-support'
import { codexServerLaunch, codexSocketPath, type CodexCommand } from './codex-server'

let folder: string

beforeEach(() => {
  folder = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-codex-server-')))
})

/** Ends what a test that failed left running. */
const leftovers: (() => void)[] = []

afterEach(async () => {
  for (const end of leftovers.splice(0)) end()
  await removeTestFolder(folder)
})

/** What the session runs, with what the test changes: a new conversation with no options. */
const command = (change: Partial<CodexCommand> = {}): CodexCommand => ({
  program: { file: '/bin/codex', args: [] },
  resume: [],
  options: [],
  message: [],
  cwd: '/work/project',
  trust: null,
  ...change,
})

const RESUME = ['resume', 'thread-1']
const YOLO = '--dangerously-bypass-approvals-and-sandbox'

/** The launch of a session with these options. */
const launch = (options: string[], resume: string[] = []) =>
  codexServerLaunch(command({ options, resume }), '/tmp/s.sock')

it('names the socket after the session', () => {
  expect(codexSocketPath(path.join(path.sep, 'data'), 'session-1')).toBe(
    path.join(path.sep, 'data', 'session-1.codex.sock'),
  )
})

describe('the options of a session', () => {
  it('go to its terminal, those that skip permissions only in a new conversation', () => {
    const options = ['--model', 'gpt-6', '-c', 'a=1', '--search', YOLO]
    // What comes after the script and its name.
    expect(launch(options)!.args.slice(3)).toEqual(options)
    expect(launch(options)!.server).toEqual({ socket: '/tmp/s.sock', skipsPermissions: false })
    // Codex takes none of them for one that goes on: Hoot has it skip them instead.
    expect(launch(options, RESUME)!.args.slice(3)).toEqual(options.slice(0, -1))
    expect(launch(options, RESUME)!.server).toEqual({
      socket: '/tmp/s.sock',
      skipsPermissions: true,
    })
    // It is the one without a server.
    expect(launch(['--no-daemon', '--search'])!.args.slice(3)).toEqual(['--search'])
  })

  it('come before the first message, which is no part of them', () => {
    const message = ['--', '--search is broken']
    const { args } = codexServerLaunch(command({ options: ['-m=x'], message }), '/tmp/s.sock')!
    expect(args.slice(3)).toEqual(['-m=x', ...message])
  })

  it('keep it from having a server where one is not to be given so', () => {
    expect(launch(['--profile', 'work'])).toBeNull()
    expect(launch(['--full-auto'])).toBeNull()
    expect(launch(['fix the tests'])).toBeNull()
    expect(launch(['--model'])).toBeNull()
    // What Codex may do in a conversation that goes on is that one's own.
    const permissions = [
      ['-s', 'read-only'],
      ['--ask-for-approval=never'],
      ['-c', 'approval_policy="never"'],
      ['--config=sandbox_workspace_write.network_access=true'],
    ]
    for (const options of permissions) {
      expect(launch(options)?.args.slice(3)).toEqual(options)
      expect(launch(options, RESUME)).toBeNull()
    }
  })
})

/**
 * Stands in for Codex: its server, its terminal attached to that, or Codex by
 * itself. Each notes what it is told in the log, and the server ends once
 * told so twice, as Codex's does while a conversation runs.
 */
const CODEX = `
const fs = require('node:fs')
const args = process.argv.slice(2)
const role = args.includes('app-server') ? 'server' : args.includes('--remote') ? 'terminal' : 'alone'
const log = (what) => fs.appendFileSync(process.env.LOG, JSON.stringify([role, what]) + '\\n')
// Once it takes keys, of which Ctrl+C is one only then.
if (role !== 'server') process.stdin.setRawMode(true)
log({ pid: process.pid, args })
if (role === 'server') {
  let told = 0
  process.on('SIGHUP', () => {})
  process.on('SIGTERM', () => {
    log('told to end')
    if ((told += 1) === 2) process.exit(0)
  })
  const address = args[args.indexOf('--listen') + 1]
  if (process.env.FAILS) process.exit(1)
  require('node:net').createServer().listen(address.slice('unix://'.length))
} else {
  process.stdin.on('data', (keys) => {
    if (String(keys) === 'q') process.exit(7)
    log({ typed: String(keys), columns: process.stdout.columns })
  })
}
`

/** Runs before it, as a program of the user's own that starts Codex as a process of its own. */
const WRAPPER = `trap 'echo "[\\"hears Ctrl+C\\"]" >> "$LOG"' INT
if [ "$2" = app-server ]; then kill -INT $$; fi
"$0" "$@"
exit $?
`

type Entry = [string, unknown?]

/** A session of the stand-in in a terminal, with what is told of it. */
function start({
  socket = 'codex.sock',
  env = {},
  wrapped = false,
  ...change
}: Partial<CodexCommand> & {
  socket?: string
  env?: Record<string, string>
  wrapped?: boolean
} = {}) {
  const [script, logFile] = [path.join(folder, 'codex.cjs'), path.join(folder, 'log')]
  fs.writeFileSync(script, CODEX)
  fs.writeFileSync(logFile, '')
  const program = wrapped
    ? { file: '/bin/sh', args: ['-c', WRAPPER, process.execPath] }
    : { file: process.execPath, args: [] }
  const given = codexServerLaunch(
    command({ cwd: folder, ...change, program: { ...program, args: [...program.args, script] } }),
    path.join(folder, socket),
  )!
  const terminal = pty.spawn(given.file, given.args, {
    cwd: folder,
    env: { PATH: '/usr/bin:/bin', LOG: logFile, ...env },
    cols: 90,
  })
  let screen = ''
  terminal.onData((data) => (screen += data))
  const exit = new Promise<{ exitCode: number; signal?: number }>((resolve) =>
    terminal.onExit(resolve),
  )
  const log = () =>
    fs
      .readFileSync(logFile, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as Entry)
  /** The process a part of Codex runs in, and its arguments; none before it started. */
  const started = (role: string) => log().find(([who]) => who === role)?.[1]
  const part = (role: string) => started(role) as { pid: number; args: string[] } | undefined
  leftovers.push(() => {
    for (const pid of [-terminal.pid, part('server')?.pid ?? -terminal.pid]) {
      try {
        process.kill(pid, 'SIGKILL')
      } catch {
        // It ended.
      }
    }
  })
  return {
    terminal,
    exit,
    log,
    screen: () => screen,
    args: (role: string) => part(role)?.args,
    async starts(role: string) {
      await expect.poll(() => part(role)?.pid).toBeDefined()
    },
    /** Whether a part of Codex that started runs. */
    runs(role: string) {
      try {
        process.kill(part(role)!.pid, 0)
        return true
      } catch {
        return false
      }
    },
  }
}

// Not on Windows, where no session has such a server.
describe.skipIf(process.platform === 'win32')('a session with a server', () => {
  it('attaches its terminal to the server, and ends as that does, with the server', async () => {
    const session = start({
      socket: `it's a "socket"`,
      options: ['-c', `greeting="it's $HOME"`, '--search'],
      message: ['--', 'say `hi`\nto "$me"'],
      trust: 'trusted',
    })
    await session.starts('terminal')
    const address = `unix://${path.join(folder, `it's a "socket"`)}`
    expect(session.args('server')).toEqual([
      'app-server',
      '-c',
      `greeting="it's $HOME"`,
      '-c',
      `projects={${JSON.stringify(folder)}={trust_level="trusted"}}`,
      '--listen',
      address,
    ])
    expect(session.args('terminal')).toEqual([
      '--remote',
      address,
      '-C',
      folder,
      '-c',
      `greeting="it's $HOME"`,
      '--search',
      '--',
      'say `hi`\nto "$me"',
    ])
    session.terminal.write('q')
    expect(await session.exit).toMatchObject({ exitCode: 7, signal: 0 })
    expect(session.runs('server')).toBe(false)
    expect(session.log().filter(([, what]) => what === 'told to end')).toHaveLength(2)
    expect(session.screen()).toBe('')
  })

  it('is the terminal it is in, whose keys and size it has', async () => {
    const session = start({ resume: RESUME })
    await session.starts('terminal')
    expect(session.args('terminal')!.slice(0, 3)).toEqual([...RESUME, '--remote'])
    // Codex asks about a folder it knows nothing of.
    expect(session.args('server')).not.toContain('-c')
    session.terminal.write('\x03')
    await expect.poll(session.log).toContainEqual(['terminal', { typed: '\x03', columns: 90 }])
    session.terminal.resize(120, 30)
    await expect
      .poll(() => {
        session.terminal.write('a')
        return session.log()
      })
      .toContainEqual(['terminal', { typed: 'a', columns: 120 }])
    session.terminal.write('q')
    expect(await session.exit).toMatchObject({ exitCode: 7 })
  })

  it('leaves Ctrl+C to what the server runs, and ends one that a program of its own started', async () => {
    const session = start({ wrapped: true })
    await session.starts('terminal')
    expect(session.log()[0]).toEqual(['hears Ctrl+C'])
    session.terminal.write('q')
    expect(await session.exit).toMatchObject({ exitCode: 7 })
    await expect.poll(() => session.runs('server')).toBe(false)
  })

  it.each([
    ['its process group is ended', (pid: number) => process.kill(-pid, 'SIGHUP')],
    ['its process alone is killed', (pid: number) => process.kill(pid, 'SIGKILL')],
  ])('leaves nothing running as %s', async (_how, end) => {
    const session = start()
    await session.starts('terminal')
    end(session.terminal.pid)
    await session.exit
    await expect.poll(() => session.runs('terminal') || session.runs('server')).toBe(false)
  })

  it('leaves nothing running as its terminal is closed', async () => {
    const session = start()
    await session.starts('terminal')
    // As when the process that holds it is gone.
    ;(session.terminal as unknown as { destroy(): void }).destroy()
    await expect.poll(() => session.runs('terminal') || session.runs('server')).toBe(false)
  })

  it('runs Codex by itself where the server does not come up', async () => {
    const session = start({ resume: RESUME, options: ['--search', YOLO], env: { FAILS: 'yes' } })
    await session.starts('alone')
    // Which can say what it may do, unlike a terminal that is attached to a server.
    expect(session.args('alone')).toEqual([...RESUME, '--no-daemon', YOLO, '--search'])
    process.kill(-session.terminal.pid, 'SIGHUP')
    expect(await session.exit).toMatchObject({ signal: 1 })
    await expect.poll(() => session.runs('alone')).toBe(false)
  })
})
