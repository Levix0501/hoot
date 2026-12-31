// Hoot's extension for Pi, which tells Hoot which conversation each message
// the user sends in a Pi session of Hoot's goes to, and the model the user
// picks in it, as with /model, whose provider Hoot shows; and which gives Pi,
// in a session on a provider of the user's, that provider, from the file the
// session's HOOT_PI_PROVIDER names. Hoot gives it to every Pi session it
// starts, with `-e`, and Pi runs it in the session's own process, TypeScript
// and all, again each time the session goes on to another conversation. It
// reports by running hoot's `hook` command with Hoot's own executable, as
// hoot's launchers run hoot, with the input a Codex hook gives it. It also
// has the page follow the conversation that can show the session as a chat
// (see chat-view.ts). It prints nothing, which Pi would show in its own
// screen, and changes nothing else in Pi: given to a Pi Hoot did not start,
// it reports nothing.
//
// Hoot also gives it to each run of Pi that writes an issue for the Tasks
// page's chat, whose HOOT_PI_READABLE names the folders the run may read in:
// there it reports nothing, and keeps Pi's tools to reading, searching and
// listing files in those folders alone.
import { spawn } from 'node:child_process'
import { readFileSync, realpathSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { followChat, type PiChatApi } from './chat-view.ts'

/**
 * The variable that names the file of the provider of the user's a session
 * runs on (see `PiSessionProvider`): `HOOT_PI_PROVIDER` in `HOOT_ENV`.
 */
export const HOOT_PI_PROVIDER = 'HOOT_PI_PROVIDER'

/**
 * The variable that names, in a run of Pi that writes an issue, the folders
 * it may read in, as a JSON array of whole paths: `HOOT_PI_READABLE` in
 * `HOOT_ENV`.
 */
export const HOOT_PI_READABLE = 'HOOT_PI_READABLE'

/** What the extension reads of the context Pi gives its events. */
export interface PiContext {
  readonly sessionManager: {
    /** The conversation's id, which Pi calls a session's. */
    getSessionId(): string
    /** The folder it works in. */
    getCwd(): string
  }
}

/** What the extension reads of a model Pi picked. */
export interface PiModelEvent {
  readonly model?: { readonly provider?: string; readonly id?: string }
}

/** What the extension reads of a call of a tool the model makes. */
export interface PiToolCall {
  readonly toolName: string
  readonly input: Readonly<Record<string, unknown>>
}

/** What the extension reads of the context Pi gives a call of a tool. */
export interface PiToolContext {
  /** The folder the run works in, which a relative path is in. */
  readonly cwd: string
}

/** What keeps a call of a tool from running, and the reason the model is told. */
export interface ToolBlock {
  readonly block: true
  readonly reason: string
}

/** What the extension uses of what Pi gives it, besides what the chat view does. */
export interface PiApi {
  on(event: 'agent_start', handler: (event: unknown, context: PiContext) => void): void
  on(event: 'model_select', handler: (event: PiModelEvent, context: PiContext) => void): void
  on(
    event: 'tool_call',
    handler: (event: PiToolCall, context: PiToolContext) => ToolBlock | undefined,
  ): void
  registerProvider(name: string, config: Record<string, unknown>): void
}

/** What tells hoot's `hook` command of a message, as the input of a Codex hook does. */
export interface MessageReport {
  readonly hook_event_name: 'UserPromptSubmit'
  /** The conversation the message went to. */
  readonly session_id: string
  /** The folder of that conversation. */
  readonly cwd?: string
}

/** What tells hoot's `hook` command of a model picked in a conversation, with its provider. */
export interface ModelReport {
  readonly hook_event_name: 'ModelSelected'
  readonly session_id: string
  readonly provider_id: string
  readonly model_id: string
}

/**
 * What tells Hoot of the conversation a turn of Pi's agent is in, which
 * starts once the user sent a message, with its folder; `null` while Pi
 * names no conversation.
 */
export function messageReport(context: PiContext): MessageReport | null {
  const id = context.sessionManager.getSessionId()
  if (typeof id !== 'string' || id === '') return null
  const folder = context.sessionManager.getCwd()
  return {
    hook_event_name: 'UserPromptSubmit',
    session_id: id,
    ...(typeof folder === 'string' && folder !== '' ? { cwd: folder } : {}),
  }
}

/** The provider of the user's a session runs on, as Pi has it and as Hoot knows it. */
export interface SessionProvider {
  /** The name Pi has it under. */
  readonly name: string
  /** How Hoot is told of a model of it picked, which names it exactly. */
  readonly reportedAs: string
}

/**
 * What tells Hoot of the model Pi went on with, as `/model` picks one, with
 * its provider as Pi names it, or for the session's own provider of the
 * user's, as Hoot knows it; `null` for none.
 */
export function modelReport(
  event: PiModelEvent,
  context: PiContext,
  session: SessionProvider | ReadonlyMap<string, string> | null = null,
): ModelReport | null {
  const id = context.sessionManager.getSessionId()
  const provider = event.model?.provider
  const model = event.model?.id
  if (typeof id !== 'string' || id === '') return null
  if (typeof provider !== 'string' || provider === '') return null
  if (typeof model !== 'string' || model === '') return null
  const mapped =
    session === null
      ? undefined
      : 'get' in session
        ? session.get(provider)
        : provider === session.name
          ? session.reportedAs
          : undefined
  return {
    hook_event_name: 'ModelSelected',
    session_id: id,
    provider_id: mapped ?? provider,
    model_id: model,
  }
}

/**
 * Runs hoot's `hook` command with a report on its input, as the launchers of
 * hoot run hoot: with Hoot's executable as Node.js, without the options of
 * the user's own Node.js. It shows nothing of what it prints, and goes on in
 * the background.
 */
function send(node: string, cli: string, report: MessageReport | ModelReport): void {
  const env: Record<string, string> = {}
  for (const [name, value] of Object.entries(process.env)) {
    const upper = name.toUpperCase()
    if (value !== undefined && upper !== 'NODE_OPTIONS' && upper !== 'ELECTRON_RUN_AS_NODE') {
      env[name] = value
    }
  }
  env.ELECTRON_RUN_AS_NODE = '1'
  const child = spawn(node, [cli, 'hook'], {
    env,
    stdio: ['pipe', 'ignore', 'ignore'],
    windowsHide: true,
  })
  child.on('error', () => {})
  child.stdin.on('error', () => {})
  child.stdin.end(JSON.stringify(report))
}

/**
 * Gives Pi the provider of the user's that the session's file holds, under
 * the name its `--model` picks it by, where the session has one.
 */
function registerSessionProvider(pi: PiApi, file: string | undefined): SessionProvider | null {
  if (!file) return null
  try {
    const given = JSON.parse(readFileSync(file, 'utf8')) as {
      name?: unknown
      reportedAs?: unknown
      config?: unknown
    }
    if (
      typeof given.name !== 'string' ||
      typeof given.reportedAs !== 'string' ||
      typeof given.config !== 'object' ||
      !given.config
    ) {
      return null
    }
    pi.registerProvider(given.name, given.config as Record<string, unknown>)
    return { name: given.name, reportedAs: given.reportedAs }
  } catch {
    // Pi says it lacks the model its `--model` names.
    return null
  }
}

/** The tools of Pi's that look at files, each in the folder its `path` names. */
const LOOKING_TOOLS = new Set(['read', 'grep', 'find', 'ls'])

/** The spaces Pi's tools read as plain ones in a path. */
const UNICODE_SPACES = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g

/**
 * A path as Windows names it where it is given as Git Bash, WSL or Cygwin
 * name it, as Pi's tools take it there: `/c/Users`, `/mnt/c/Users` and
 * `/cygdrive/c/Users` as `C:\Users`; any other as it is.
 */
export function windowsDrivePath(value: string): string {
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return value
  const match = /^\/(?:mnt\/|cygdrive\/)?([a-z])(?:\/(.*))?$/i.exec(value)
  if (match === null) return value
  return `${match[1]!.toUpperCase()}:\\${match[2]?.replaceAll('/', '\\') ?? ''}`
}

/**
 * The file or folder a tool's path names, as Pi's tools find it: without a
 * leading `@`, with Unicode spaces as plain ones, `~` as the home folder, a
 * `file://` address as its path, and a relative path in `cwd`.
 */
export function toolPath(
  given: string,
  cwd: string,
  home = os.homedir(),
  platform: NodeJS.Platform = process.platform,
): string {
  let value = given.replace(UNICODE_SPACES, ' ')
  if (value.startsWith('@')) value = value.slice(1)
  if (platform === 'win32') value = windowsDrivePath(value)
  if (value === '~') value = home
  else if (value.startsWith('~/') || (platform === 'win32' && value.startsWith('~\\'))) {
    value = path.join(home, value.slice(2))
  }
  if (value.startsWith('file://')) value = fileURLToPath(value)
  return path.resolve(cwd, value)
}

/** A path with its links followed, as far as it is there. */
function realPath(target: string): string {
  const rest: string[] = []
  let current = target
  for (;;) {
    try {
      return path.join(realpathSync.native(current), ...rest.toReversed())
    } catch {
      const parent = path.dirname(current)
      if (parent === current) return target
      rest.push(path.basename(current))
      current = parent
    }
  }
}

/** Whether `target` is `folder` or in it. */
function isIn(target: string, folder: string): boolean {
  const relative = path.relative(folder, target)
  return (
    relative === '' ||
    (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))
  )
}

/** The folders a run may read in, with their links followed, as the variable names them; none for any other value. */
export function readableFolders(value: string | undefined): string[] {
  try {
    const given: unknown = JSON.parse(value ?? '[]')
    return Array.isArray(given)
      ? given
          .filter(
            (folder): folder is string => typeof folder === 'string' && path.isAbsolute(folder),
          )
          .map(realPath)
      : []
  } catch {
    return []
  }
}

/**
 * What keeps a call of a tool from running in a run that writes an issue:
 * one of a tool that does not look at files, and one that looks outside
 * `folders`, with its links followed (see `readableFolders`); `undefined`
 * for one that may run.
 */
export function toolBlock(
  call: PiToolCall,
  context: PiToolContext,
  folders: readonly string[],
): ToolBlock | undefined {
  if (!LOOKING_TOOLS.has(call.toolName)) {
    return { block: true, reason: `${call.toolName} is not available here.` }
  }
  const given =
    typeof call.input.path === 'string' && call.input.path !== '' ? call.input.path : '.'
  const target = realPath(toolPath(given, context.cwd))
  if (folders.some((folder) => isIn(target, folder))) return undefined
  return { block: true, reason: `${given} is outside the folders you may look at.` }
}

export default function hoot(pi: PiApi & PiChatApi): void {
  const env = process.env
  const session = registerSessionProvider(pi, env[HOOT_PI_PROVIDER])
  const providers = new Map<string, string>()
  if (session !== null) providers.set(session.name, session.reportedAs)
  // A run that writes an issue, which is no session to report.
  const readable = env[HOOT_PI_READABLE]
  if (readable !== undefined) {
    const folders = readableFolders(readable)
    pi.on('tool_call', (event, context) => {
      try {
        return toolBlock(event, context, folders)
      } catch {
        return { block: true, reason: 'This cannot be read here.' }
      }
    })
    return
  }
  const { HOOT_NODE: node, HOOT_CLI: cli, HOOT_SOCKET: socket, HOOT_SESSION_ID: id } = env
  if (!node || !cli || !socket || !id) return
  followChat(pi, socket, id, providers)
  pi.on('agent_start', (_event, context) => {
    try {
      const report = messageReport(context)
      if (report !== null) send(node, cli, report)
    } catch {
      // Hoot reads Pi's records instead.
    }
  })
  pi.on('model_select', (event, context) => {
    try {
      const report = modelReport(event, context, providers)
      if (report !== null) send(node, cli, report)
    } catch {
      // The chat goes on with the model it had.
    }
  })
}
