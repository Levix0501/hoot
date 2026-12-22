import { execFile } from 'node:child_process'
import net from 'node:net'
import type { RunningPage } from '../../shared/browser'

/** How long a server has to take a connection. */
const CONNECT_TIMEOUT_MS = 1_000

/** The programs that run another program or a file: `node vite.js`, `python3 app.py`. */
const INTERPRETER = /^(?:node|bun|deno|python[\d.]*|ruby|perl|php|sh|bash|zsh|dash|fish)$/i

/** A shell that runs one command for another program: `sh -c "vite"`. */
const SHELL_COMMAND = /^(?:\S*\/)?(?:sh|bash|zsh|dash|fish)\s+-\w*c\b/

/** Docker, which listens itself at the ports of its containers: it says nothing of what runs there. */
const DOCKER = /(?:^|\/)com\.docker\.backend\b/

/** A process that runs on this computer. */
export interface ProcessInfo {
  parent: number
  /** Its process group: a shell gives each command typed into it a group of its own. */
  group: number
  /** Its command line. */
  command: string
}

/** The host and the port a page's address names, as a connection takes them. */
function endOf(url: string): { host: string; port: number } {
  const { hostname, port, protocol } = new URL(url)
  return {
    host: hostname.replace(/^\[|\]$/g, ''),
    port: port === '' ? (protocol === 'https:' ? 443 : 80) : Number(port),
  }
}

/** Whether something listens at an address. */
function isListening(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect(endOf(url))
    const settle = (listening: boolean) => {
      socket.destroy()
      resolve(listening)
    }
    socket.setTimeout(CONNECT_TIMEOUT_MS, () => settle(false))
    socket.once('connect', () => settle(true))
    socket.once('error', () => settle(false))
  })
}

/** What a program of the system printed; nothing when it could not run. */
function output(file: string, args: readonly string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile(
      file,
      args,
      // Paths and commands as they are, not with escapes in place of their other letters.
      {
        env: { ...process.env, LC_ALL: 'en_US.UTF-8' },
        timeout: 5_000,
        maxBuffer: 16 * 1024 * 1024,
      },
      (_error, stdout) => resolve(stdout),
    )
  })
}

/**
 * What `lsof -F` printed, by process: the names (`n`) it lists for each, such
 * as the addresses the process listens at, or its working directory.
 */
export function parseLsof(text: string): Map<number, string[]> {
  const names = new Map<number, string[]>()
  let current: string[] = []
  for (const line of text.split('\n')) {
    if (line.startsWith('p')) {
      const pid = Number(line.slice(1))
      current = names.get(pid) ?? []
      names.set(pid, current)
    } else if (line.startsWith('n')) {
      current.push(line.slice(1))
    }
  }
  return names
}

/** The processes `ps -axwwo pid=,ppid=,pgid=,command=` printed, by their ids. */
export function parseProcesses(text: string): Map<number, ProcessInfo> {
  const processes = new Map<number, ProcessInfo>()
  for (const line of text.split('\n')) {
    const match = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.*?)\s*$/.exec(line)
    if (match === null) continue
    processes.set(Number(match[1]), {
      parent: Number(match[2]),
      group: Number(match[3]),
      command: match[4]!,
    })
  }
  return processes
}

/** The name of a program or a script, without its folder. */
function nameOf(file: string): string {
  return file.slice(file.lastIndexOf('/') + 1)
}

/** Where a script is that a program's name leads to, such as `pnpm` or `vite`, not its path as typed. */
const INSTALLED = /^\/|(?:^|\/)node_modules\//

/**
 * A command line as it is typed: programs without their folders, and an
 * installed script by its name, without the program that runs it: `pnpm dev`
 * for `node /usr/local/bin/pnpm dev`, `vite --port 3000` for
 * `node node_modules/vite/bin/vite.js --port 3000`.
 */
export function shownCommand(command: string): string {
  const [program = '', script, ...rest] = command.split(/\s+/)
  if (script !== undefined && INTERPRETER.test(nameOf(program)) && INSTALLED.test(script)) {
    return [nameOf(script).replace(/\.[cm]?js$/, ''), ...rest].join(' ')
  }
  return [nameOf(program), ...(script === undefined ? [] : [script]), ...rest].join(' ')
}

/**
 * The command that started the server of process `pid`, as it was typed, or
 * as an agent ran it: the outermost of its process group, past the shells
 * that only run a command for another program. For `pnpm dev`, whose script
 * runs Vite, that is `pnpm dev`. `null` for a container's.
 */
export function serverCommand(
  pid: number,
  processes: ReadonlyMap<number, ProcessInfo>,
): string | null {
  const server = processes.get(pid)
  if (server === undefined || DOCKER.test(server.command)) return null
  let { command } = server
  const seen = new Set([pid])
  for (let at = server.parent; !seen.has(at);) {
    seen.add(at)
    const process = processes.get(at)
    if (process === undefined || process.group !== server.group) break
    if (!SHELL_COMMAND.test(process.command)) command = process.command
    at = process.parent
  }
  return shownCommand(command)
}

/**
 * Of the pages at `urls`, those a server serves now, with the command that
 * started it. On macOS, which tells which process listens at a port and
 * where it runs, a page is left out when its server runs elsewhere, as
 * `isElsewhere` says of the server's working directory: another worktree's
 * development server may have taken a port since the address showed. Of
 * another computer's pages, for which it is `null`, only that they are
 * served can be told.
 */
export async function runningPages(
  urls: readonly string[],
  isElsewhere: ((directory: string) => Promise<boolean>) | null,
): Promise<RunningPage[]> {
  const listening = await Promise.all(urls.map(isListening))
  const open = urls.filter((_, index) => listening[index])
  if (open.length === 0 || isElsewhere === null || process.platform !== 'darwin') {
    return open.map((url) => ({ url, command: null }))
  }
  const ports = [...new Set(open.map((url) => endOf(url).port))]
  const listeners = parseLsof(
    await output('/usr/sbin/lsof', [
      '-nP',
      ...ports.map((port) => `-iTCP:${port}`),
      '-sTCP:LISTEN',
      '-Fpn',
    ]),
  )
  const [directories, processes] = await Promise.all([
    listeners.size === 0
      ? ''
      : output('/usr/sbin/lsof', [
          '-a',
          '-d',
          'cwd',
          '-p',
          [...listeners.keys()].join(','),
          '-Fpn',
        ]),
    output('/bin/ps', ['-axwwo', 'pid=,ppid=,pgid=,command=']),
  ]).then(([cwd, ps]) => [parseLsof(cwd), parseProcesses(ps)] as const)

  const pages = await Promise.all(
    open.map(async (url): Promise<RunningPage | null> => {
      const { port } = endOf(url)
      const servers = [...listeners]
        .filter(([, addresses]) => addresses.some((address) => address.endsWith(`:${port}`)))
        .map(([pid]) => pid)
      // One of another user's is not listed: it is only known to be there.
      if (servers.length === 0) return { url, command: null }
      const elsewhere = await Promise.all(
        servers.map(async (pid) => {
          const directory = directories.get(pid)?.[0]
          return directory !== undefined && (await isElsewhere(directory))
        }),
      )
      const own = servers.find((_, index) => !elsewhere[index])
      return own === undefined ? null : { url, command: serverCommand(own, processes) }
    }),
  )
  return pages.filter((page) => page !== null)
}
