import { spawn as spawnProcess, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { messages } from '../../shared/i18n/messages'
import { setEnvVariable, type Env } from '../env/env'
import { commandProgram } from '../tools/command-program'
import { writeHootOpenCodeConfig, type OpenCodeServer } from './opencode-config'

/** How long OpenCode may take to say where its server listens. */
const START_TIMEOUT_MS = 30_000

/** How long a server may take to end as Hoot quits before it is made to. */
const STOP_TIMEOUT_MS = 2_000

/** How long Hoot waits for a server a Hoot that did not quit left running to answer. */
const LEFT_OVER_TIMEOUT_MS = 2_000

/**
 * How long after a change of its configuration Hoot writes the same again. On
 * macOS, a server that starts to watch another folder, as it does for each
 * session in a folder new to it, loses the changes on their way to it. One
 * that took the change finds nothing new and does nothing.
 */
const WRITE_AGAIN_MS = [1_000, 5_000]

/** The user name a server of OpenCode's takes its password with. */
const SERVER_USER = 'opencode'

/** How much of a server's output Hoot keeps, for the error of one that did not start. */
const OUTPUT_KEPT = 8_192

/** How often Hoot reads a starting server's output for where it listens. */
const OUTPUT_POLL_MS = 50

/**
 * Run as Node.js by Hoot's executable on Windows, detached from Hoot, with
 * the server's program and arguments: starts the server with a console of
 * its own that has no window, which the console programs the server starts
 * share, passes on its output, and ends with it. A server started detached
 * by Hoot itself would have no console, and every console program it starts
 * would open a window; one started attached would end as Hoot quits, as
 * Windows ends every process Node.js starts attached when it exits. Ending
 * this process ends the server the same way.
 */
const WINDOWS_LAUNCHER = `const { spawn } = require('node:child_process')
const [file, ...args] = process.argv.slice(1)
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
const child = spawn(file, args, { env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
child.stdout.pipe(process.stdout)
child.stderr.pipe(process.stderr)
child.on('error', (error) => {
  process.stderr.write(error.message + '\\n')
  process.exit(1)
})
// Once its output has all been passed on.
child.on('close', (code) => process.exit(code ?? 1))
`

/** A server that runs, as Hoot notes it for the next Hoot (see `OpenCodeServersOptions.stateFile`). */
interface NotedServer extends OpenCodeServer {
  /** Its process; on Windows, that of the launcher that runs it (see `WINDOWS_LAUNCHER`). */
  pid: number
  /** The file its output goes to. */
  log?: string
}

interface Running {
  server: OpenCodeServer
  child: ChildProcess
  log: string
}

export interface OpenCodeServersOptions {
  /**
   * The file of Hoot's configuration of OpenCode, which its servers take
   * besides the user's own (see `hootOpenCodeConfig`).
   */
  configFile: string
  /** Hoot's configuration of OpenCode as it is now, or a promise of it. */
  config(): unknown
  /**
   * Where Hoot notes the servers that run, so that those a Hoot that did not
   * quit left running are stopped as the next one starts.
   */
  stateFile: string
  /** The folder its servers run in. */
  cwd: string
  /**
   * On Windows, the executable that runs `WINDOWS_LAUNCHER` as Node.js: one
   * an update of Hoot does not replace, as the staged copy of Hoot's
   * executable. The one running by default.
   */
  launcher?: () => Promise<string>
  platform?: NodeJS.Platform
  spawn?: typeof spawnProcess
  fetch?: typeof fetch
}

/** The last line a program wrote that holds something; `''` for none. */
function lastLine(output: string): string {
  return (
    output
      .split('\n')
      .map((line) => line.trim())
      .findLast((line) => line !== '') ?? ''
  )
}

/**
 * The servers of OpenCode's that Hoot runs for its own sessions of OpenCode,
 * with `opencode serve`: one for each OpenCode it runs, by its command and
 * the file that leads to, which an update replaces, each on a port of the
 * computer's own address that the system picks, asking for a password of its
 * own. Each takes Hoot's configuration of OpenCode, the user's providers,
 * from its file (`OPENCODE_CONFIG`), besides the user's own configuration,
 * and reads either again as it changes. The user's own background service is
 * left alone. A server starts when a session first needs it, again for the
 * next one after it ended, and stops as Hoot quits.
 */
export class OpenCodeServers {
  private readonly running = new Map<string, Promise<Running>>()
  /** The servers' processes, from their start until they end. */
  private readonly children = new Set<ChildProcess>()
  /** Servers started by a previous Hoot that are still serving live sessions. */
  private readonly adopted = new Map<number, NotedServer>()
  private readonly spawn: typeof spawnProcess
  private readonly fetch: typeof fetch
  private readonly platform: NodeJS.Platform
  /** The configuration's text as it was last written; `null` before the first write. */
  private written: string | null = null
  /** Settles once the configuration is written as often as asked so far (see `writeConfig`). */
  private writing: Promise<unknown> = Promise.resolve()
  /** Write the last change again (see `WRITE_AGAIN_MS`). */
  private writeAgain: NodeJS.Timeout[] = []
  /** The servers a Hoot that did not quit left running being stopped (see `stopLeftOver`). */
  private leftOver: Promise<void> = Promise.resolve()

  constructor(private readonly options: OpenCodeServersOptions) {
    this.spawn = options.spawn ?? spawnProcess
    this.fetch = options.fetch ?? fetch
    this.platform = options.platform ?? process.platform
  }

  /** The folder of the files the servers' output goes to, beside the state file. */
  private logFolder(): string {
    return path.join(path.dirname(this.options.stateFile), 'opencode-server-logs')
  }

  /** Removes the files of the servers' output, other than those of `kept`. */
  private async removeLogs(kept: ReadonlySet<string> = new Set()): Promise<void> {
    const folder = this.logFolder()
    const names = await fs.readdir(folder).catch(() => [])
    await Promise.all(
      names
        .map((name) => path.join(folder, name))
        .filter((log) => !kept.has(log))
        // One a server that is ending still holds is removed next time.
        .map((log) => fs.rm(log, { force: true }).catch(() => {})),
    )
  }

  /** The server for the OpenCode at `command`: the one that runs for it, else a new one. */
  async ensure(command: string, env: Env): Promise<OpenCodeServer> {
    await this.leftOver
    const key = await this.keyOf(command)
    let running = this.running.get(key)
    if (running === undefined) {
      const started = this.start(command, env, key)
      running = started
      this.running.set(key, started)
      started.catch(() => {
        if (this.running.get(key) === started) this.running.delete(key)
      })
    }
    return (await running).server
  }

  /** Whether a server runs, or starts, for any OpenCode. */
  runsAny(): boolean {
    return this.running.size > 0 || this.adopted.size > 0
  }

  /**
   * Writes Hoot's configuration of OpenCode again while a server runs, which
   * reads it again: as the user's providers, what models.dev tells of their
   * models, or the user's prompts and skills, change. The same is written
   * again a little later (see `WRITE_AGAIN_MS`).
   */
  async configChanged(): Promise<void> {
    if (!this.runsAny() || !(await this.writeConfig())) return
    this.writeAgain.forEach(clearTimeout)
    this.writeAgain = WRITE_AGAIN_MS.map((ms) =>
      setTimeout(() => {
        if (this.runsAny()) this.writeConfig(true).catch(() => {})
      }, ms).unref(),
    )
  }

  /**
   * Detaches running servers so they stay alive for background OpenCode
   * sessions after Hoot closes or restarts for an update. Their output goes
   * to files, not to Hoot (see `start`).
   */
  detach(): void {
    for (const child of this.children) child.unref()
  }

  /**
   * Stops every server Hoot runs, as it quits, those that do not end in a
   * moment by force, then removes its configuration of OpenCode, which holds
   * keys.
   */
  async stopAll(): Promise<void> {
    this.writeAgain.forEach(clearTimeout)
    const running = await Promise.all(
      [...this.running.values()].map((started) => started.catch(() => null)),
    )
    this.running.clear()
    const adopted = [...this.adopted.values()]
    this.adopted.clear()
    await Promise.all([
      ...running.flatMap((entry) => (entry === null ? [] : [stopChild(entry.child)])),
      ...adopted.map(async (server) => {
        if (await this.answersAsHoots(server)) {
          try {
            process.kill(server.pid)
          } catch {
            // Gone meanwhile.
          }
        }
      }),
    ])
    this.written = null
    await Promise.all([
      fs.rm(this.options.stateFile, { force: true }),
      fs.rm(this.options.configFile, { force: true }),
      this.removeLogs(),
    ]).catch(() => {})
  }

  /**
   * Adopts running servers noted by a previous Hoot when background OpenCode
   * sessions are still alive, pruning any stale entries from the state file.
   */
  adoptLeftOver(): Promise<void> {
    this.leftOver = this.adoptNoted()
    return this.leftOver
  }

  private async adoptNoted(): Promise<void> {
    const noted = await fs
      .readFile(this.options.stateFile, 'utf8')
      .then((text) => JSON.parse(text) as unknown)
      .catch(() => null)
    const servers = Array.isArray(noted) ? noted.filter(isNotedServer) : []
    await Promise.all(
      servers.map(async (server) => {
        if (await this.answersAsHoots(server)) {
          this.adopted.set(server.pid, server)
        }
      }),
    )
    await this.noteServers()
    await this.removeLogs(new Set([...this.adopted.values()].flatMap((server) => server.log ?? [])))
  }

  /**
   * Stops the servers a Hoot that did not quit left running, as it notes them
   * (see `OpenCodeServersOptions.stateFile`), and removes the configuration
   * they took, as the one Hoot that runs starts; a server of its own waits
   * for that. A server is stopped only where it still answers at its address
   * as one of Hoot's does: asking for a password, and taking Hoot's, so that
   * no other program is stopped in its place.
   */
  stopLeftOver(): Promise<void> {
    this.leftOver = this.stopNoted()
    return this.leftOver
  }

  /** Stops the servers noted (see `stopLeftOver`). */
  private async stopNoted(): Promise<void> {
    const noted = await fs
      .readFile(this.options.stateFile, 'utf8')
      .then((text) => JSON.parse(text) as unknown)
      .catch(() => null)
    const servers = Array.isArray(noted) ? noted.filter(isNotedServer) : []
    await Promise.all(
      servers.map(async (server) => {
        if (await this.answersAsHoots(server)) {
          try {
            process.kill(server.pid)
          } catch {
            // Gone meanwhile.
          }
        }
      }),
    )
    await Promise.all([
      fs.rm(this.options.stateFile, { force: true }),
      fs.rm(this.options.configFile, { force: true }),
      this.removeLogs(),
    ]).catch(() => {})
  }

  /** What tells the servers of two OpenCodes apart: the command and the file it leads to. */
  private async keyOf(command: string): Promise<string> {
    const file = await fs.stat(command).catch(() => null)
    return `${command}\n${file?.mtimeMs ?? ''}\n${file?.size ?? ''}`
  }

  /** Starts a server of the OpenCode at `command`, with Hoot's configuration written first. */
  private async start(command: string, env: Env, key: string): Promise<Running> {
    await this.writeConfig()
    const program = await commandProgram(command, env)
    const password = randomBytes(32).toString('base64url')
    const serverEnv = { ...env }
    setEnvVariable(serverEnv, 'OPENCODE_CONFIG', this.options.configFile)
    setEnvVariable(serverEnv, 'OPENCODE_SERVER_PASSWORD', password)
    const args = [...program.args, 'serve', '--port', '0', '--hostname', '127.0.0.1']
    // Its output goes to a file of its own rather than to Hoot: a server that
    // goes on serving background sessions after Hoot quits must not write
    // into a pipe that nobody reads any more.
    await fs.mkdir(this.logFolder(), { recursive: true })
    const log = path.join(this.logFolder(), `server-${randomBytes(8).toString('hex')}.log`)
    const output = await fs.open(log, 'w')
    let child: ChildProcess
    try {
      if (this.platform === 'win32') {
        const launcherEnv = { ...serverEnv }
        setEnvVariable(launcherEnv, 'ELECTRON_RUN_AS_NODE', '1')
        const launcher = (await this.options.launcher?.()) ?? process.execPath
        child = this.spawn(launcher, ['-e', WINDOWS_LAUNCHER, program.file, ...args], {
          cwd: this.options.cwd,
          env: launcherEnv,
          // Lives on after Hoot quits (see `WINDOWS_LAUNCHER`).
          detached: true,
          stdio: ['ignore', output.fd, output.fd],
          windowsHide: true,
        })
      } else {
        child = this.spawn(program.file, args, {
          cwd: this.options.cwd,
          env: serverEnv,
          // In a process group of its own, which signals to Hoot's leave alone.
          detached: true,
          stdio: ['ignore', output.fd, output.fd],
        })
      }
    } finally {
      // The server has a handle of its own.
      await output.close()
    }
    this.children.add(child)
    child.once('error', () => this.children.delete(child))
    child.once('exit', () => this.children.delete(child))
    const readOutput = async () =>
      (await fs.readFile(log, 'utf8').catch(() => '')).slice(-OUTPUT_KEPT)
    const url = await new Promise<string>((resolve, reject) => {
      let settled = false
      const finish = (settle: () => void) => {
        if (settled) return
        settled = true
        clearInterval(poll)
        clearTimeout(timer)
        settle()
      }
      const poll = setInterval(() => {
        void readOutput().then((text) => {
          const listening = /listening on (http:\/\/\S+)/.exec(text)
          if (listening !== null) finish(() => resolve(listening[1]!))
        })
      }, OUTPUT_POLL_MS)
      const timer = setTimeout(() => {
        finish(() => {
          child.kill()
          reject(new Error(messages().sessions.openCodeServerTimedOut))
        })
      }, START_TIMEOUT_MS)
      child.once('error', (error) => finish(() => reject(error)))
      child.once('exit', (code, signal) => {
        void readOutput().then((text) =>
          finish(() => {
            const reason = lastLine(text)
            reject(
              new Error(reason === '' ? messages().agents.version.ended(code ?? signal) : reason),
            )
          }),
        )
      })
    }).catch(async (error: unknown) => {
      await fs.rm(log, { force: true }).catch(() => {})
      throw error
    })
    const running: Running = { server: { url, password }, child, log }
    // One that ends is started again for the next session that needs it.
    child.once('exit', () => {
      void (async () => {
        const current = this.running.get(key)
        if (current !== undefined && (await current.catch(() => null)) === running) {
          this.running.delete(key)
        }
        await this.noteServers()
        await fs.rm(log, { force: true }).catch(() => {})
      })()
    })
    void this.noteServers()
    return running
  }

  /**
   * Writes Hoot's configuration of OpenCode, when it changed since it was
   * last written, or either way with `unchanged`: one write after another, so
   * that of two changes in a row the first, which may take longer, is not
   * written over the second. Returns whether it wrote it.
   */
  private writeConfig(unchanged = false): Promise<boolean> {
    const write = this.writing.then(async () => {
      const config: unknown = await this.options.config()
      const text = JSON.stringify(config)
      if (text === this.written && !unchanged) return false
      await writeHootOpenCodeConfig(this.options.configFile, config)
      this.written = text
      return true
    })
    this.writing = write.catch(() => {})
    return write
  }

  /** Notes the servers that run for the next Hoot (see `OpenCodeServersOptions.stateFile`). */
  private async noteServers(): Promise<void> {
    const running = await Promise.all(
      [...this.running.values()].map((started) => started.catch(() => null)),
    )
    const owned: NotedServer[] = running.flatMap((entry) =>
      entry === null || entry.child.pid === undefined || entry.child.exitCode !== null
        ? []
        : [{ ...entry.server, pid: entry.child.pid, log: entry.log }],
    )
    const adopted: NotedServer[] = []
    for (const [pid, server] of this.adopted) {
      if (isProcessAlive(pid)) adopted.push(server)
      else this.adopted.delete(pid)
    }
    const noted = [...owned, ...adopted]
    try {
      if (noted.length === 0) await fs.rm(this.options.stateFile, { force: true })
      else await fs.writeFile(this.options.stateFile, JSON.stringify(noted), { mode: 0o600 })
    } catch (error) {
      console.error("Could not note Hoot's OpenCode servers:", error)
    }
  }

  /**
   * Whether a server answers at its address as one of Hoot's does: refusing
   * a request without its password, and taking one with it.
   */
  private async answersAsHoots(server: OpenCodeServer): Promise<boolean> {
    const status = async (password: string | null) => {
      const headers: Record<string, string> =
        password === null
          ? {}
          : {
              authorization: `Basic ${Buffer.from(`${SERVER_USER}:${password}`).toString('base64')}`,
            }
      const answer = await this.fetch(new URL('/api/info', server.url), {
        headers,
        signal: AbortSignal.timeout(LEFT_OVER_TIMEOUT_MS),
      })
      await answer.body?.cancel()
      return answer.status
    }
    try {
      return (await status(null)) === 401 && (await status(server.password)) === 200
    } catch {
      return false
    }
  }
}

function isNotedServer(value: unknown): value is NotedServer {
  if (typeof value !== 'object' || value === null) return false
  const entry = value as Record<string, unknown>
  return (
    typeof entry.url === 'string' &&
    /^http:\/\/127\.0\.0\.1:\d+\/?$/.test(entry.url) &&
    typeof entry.password === 'string' &&
    typeof entry.pid === 'number' &&
    Number.isInteger(entry.pid) &&
    entry.pid > 0 &&
    (entry.log === undefined || typeof entry.log === 'string')
  )
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** Ends a server's process, by force where it does not end in a moment. */
async function stopChild(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return
  const ended = new Promise<void>((resolve) => child.once('exit', () => resolve()))
  child.kill()
  const timer = setTimeout(() => child.kill('SIGKILL'), STOP_TIMEOUT_MS)
  await ended
  clearTimeout(timer)
}
