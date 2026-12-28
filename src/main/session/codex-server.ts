import path from 'node:path'
import type { CodexServer } from '../../shared/pty-protocol'
import type { CodexTrust } from '../agents/codex-options'
import { tomlString } from '../providers/codex-config'

/**
 * The socket the app server of a Codex session's own listens on, named after
 * the session in `folder`; its launch's cleanup removes it.
 */
export function codexSocketPath(folder: string, sessionId: string): string {
  return path.join(folder, `${sessionId}.codex.sock`)
}

/** What a Codex session runs, as its launch has it. */
export interface CodexCommand {
  /** The program Codex runs, with the arguments before its own (see `commandProgram`). */
  program: { file: string; args: readonly string[] }
  /** The arguments that go on with a conversation; none for a new one. */
  resume: readonly string[]
  /** The options it runs with, but for `--no-daemon`: Hoot's and the user's. */
  options: readonly string[]
  /** The arguments that send its first message, if any. */
  message: readonly string[]
  cwd: string
  /**
   * Whether the user trusts `cwd`, as the configuration of Codex says of it
   * or of the repository it is a worktree of; `null` where it says nothing.
   */
  trust: CodexTrust | null
}

/** The options that go to the app server as well as to the terminal, each with a value. */
const SETTINGS = new Set(['-c', '--config', '--enable', '--disable'])
/** Those that go to the terminal alone, with whether each takes a value. */
const OPTIONS: Readonly<Record<string, boolean | undefined>> = {
  '-m': true,
  '--model': true,
  '--search': false,
  '--no-alt-screen': false,
}
/** Those of them that pick what Codex may do without asking. */
const PERMISSIONS: Readonly<Record<string, boolean | undefined>> = {
  '-a': true,
  '--ask-for-approval': true,
  '-s': true,
  '--sandbox': true,
}
/** Those with which it asks for nothing. */
const SKIPS = new Set(['--dangerously-bypass-approvals-and-sandbox', '--yolo'])
/** The settings that pick what Codex may do without asking, by the first part of their keys. */
const PERMISSION_SETTINGS = new Set([
  'approval_policy',
  'approvals_reviewer',
  'default_permissions',
  'network',
  'permissions',
  'sandbox_mode',
  'sandbox_workspace_write',
])

/** Whether the value of a setting's option picks what Codex may do without asking. */
function picksPermissions(value: string): boolean {
  return PERMISSION_SETTINGS.has(value.split(/[.=]/, 1)[0]!.trim())
}

/**
 * The options of a Codex session for its app server, and for the terminal
 * attached to that; `null` where one cannot be given so. The terminal of a
 * conversation that goes on (`resumes`) takes none that picks what Codex may
 * do without asking, as such a conversation has its own: those with which it
 * asks for nothing are in `skips` then.
 */
function splitOptions(
  options: readonly string[],
  resumes: boolean,
): { server: string[]; terminal: string[]; skips: string[] } | null {
  const split = { server: [] as string[], terminal: [] as string[], skips: [] as string[] }
  for (let index = 0; index < options.length; index += 1) {
    const argument = options[index]!
    // The one without the other server.
    if (argument === '--no-daemon') continue
    if (SKIPS.has(argument)) {
      split[resumes ? 'skips' : 'terminal'].push(argument)
      continue
    }
    const [, option = argument, given] = /^([^=]+)=([^]*)$/.exec(argument) ?? []
    const permission = PERMISSIONS[option]
    const isSetting = SETTINGS.has(option)
    const takesValue = isSetting || (OPTIONS[option] ?? permission)
    if (takesValue === undefined || (permission !== undefined && resumes)) return null
    const value = takesValue ? (given ?? options[index + 1]) : ''
    if (value === undefined || (isSetting && resumes && picksPermissions(value))) return null
    const args = takesValue && given === undefined ? [argument, value] : [argument]
    index += args.length - 1
    split.terminal.push(...args)
    if (isSetting) split.server.push(...args)
  }
  return split
}

/**
 * The option that tells the app server whether the user trusts `cwd`. Codex
 * asks about a folder its configuration says nothing of. For a worktree, it
 * goes by what is said of the repository, but not where it is attached to a
 * server: it would ask again in each new worktree.
 */
function trustOption(cwd: string, trust: CodexTrust): string[] {
  return ['-c', `projects={${tomlString(cwd)}={trust_level=${tomlString(trust)}}}`]
}

/** An argument as a POSIX shell takes it for one word. */
function quoted(argument: string): string {
  return `'${argument.replaceAll("'", `'\\''`)}'`
}

/**
 * Starts a Codex session with an app server of its own, which its terminal
 * is attached to, so that Hoot can connect to it as well, for the session's
 * chat view: `null` where one of its options cannot be given so.
 *
 * A shell runs both, as the two ends of a pipeline, and not the server in the
 * background, where it and the commands Codex runs would ignore Ctrl+C. Its
 * second end starts the terminal once the server listens on `socket`, and
 * ends the server after it: told twice to end, a server does not wait for its
 * conversations, and ends the commands they run. All of the group is told, as
 * the program Codex runs may have started the server as a process of its own.
 * The shell itself does nothing about a hang-up, so that it ends as soon as
 * its terminal is closed, which has the system tell the others. What the
 * shells say about processes that a signal ended is not for the screen.
 *
 * Where the server does not come up, Codex runs by itself, as without one,
 * and says why if that does not work either. The session is the terminal's:
 * it ends as that does, with its exit code.
 */
export function codexServerLaunch(
  { program, resume, options, message, cwd, trust }: CodexCommand,
  socket: string,
): { file: string; args: string[]; server: CodexServer } | null {
  const split = splitOptions(options, resume.length > 0)
  if (split === null) return null
  if (trust !== null) split.server.push(...trustOption(cwd, trust))
  const codex = (...args: readonly string[]) =>
    [program.file, ...program.args, ...args].map(quoted).join(' ')
  const address = `unix://${socket}`
  const script = `trap : TERM
exec 3<&0 4>&2 2>/dev/null
/bin/sh -c 'echo $$; exec "$@" >/dev/null' sh ${codex('app-server', ...split.server, '--listen', address)} </dev/null 3<&- 4>&- | (
  read -r server
  pause() { sleep 0.05 || sleep 1; }
  runs() { kill -0 "$server"; }
  finish() {
    trap '' HUP INT TERM
    kill -TERM 0
    pause
    kill -TERM 0
    tries=0
    while runs && [ $tries -lt 40 ]; do
      tries=$((tries + 1))
      pause
    done
    kill -KILL "$server"
  }
  trap 'finish; exit 129' HUP INT TERM
  tries=0
  until [ -S ${quoted(socket)} ]; do
    tries=$((tries + 1))
    if [ $tries -gt 400 ] || ! runs; then
      finish
      trap - HUP INT TERM
      exec ${codex(...resume, '--no-daemon', ...split.skips)} "$@" <&3 2>&4 3<&- 4>&-
    fi
    pause
  done
  ${codex(...resume, '--remote', address, '-C', cwd)} "$@" <&3 2>&4 3<&- 4>&-
  code=$?
  finish
  exit $code
)
`
  return {
    file: '/bin/sh',
    args: ['-c', script, 'hoot', ...split.terminal, ...message],
    server: { socket, skipsPermissions: split.skips.length > 0 },
  }
}
