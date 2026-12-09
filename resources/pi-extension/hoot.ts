// Hoot's extension for Pi, which tells Hoot which conversation each message
// the user sends in a Pi session of Hoot's goes to, and the model the user
// picks in it, as with /model, whose provider Hoot shows; and which gives Pi,
// in a session on a provider of the user's, that provider, from the file the
// session's HOOT_PI_PROVIDER names. Hoot gives it to every Pi session it
// starts, with `-e`, and Pi runs it in the session's own process, TypeScript
// and all, again each time the session goes on to another conversation. It
// reports by running hoot's `hook` command with Hoot's own executable, as
// hoot's launchers run hoot, with the input a Codex hook gives it. It prints
// nothing, which Pi would show in its own screen, and changes nothing else in
// Pi: given to a Pi Hoot did not start, it reports nothing.
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'

/**
 * The variable that names the file of the provider of the user's a session
 * runs on (see `PiSessionProvider`): `HOOT_PI_PROVIDER` in `HOOT_ENV`.
 */
export const HOOT_PI_PROVIDER = 'HOOT_PI_PROVIDER'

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

/** What the extension uses of what Pi gives it. */
export interface PiApi {
  on(event: 'agent_start', handler: (event: unknown, context: PiContext) => void): void
  on(event: 'model_select', handler: (event: PiModelEvent, context: PiContext) => void): void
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
  session: SessionProvider | null = null,
): ModelReport | null {
  const id = context.sessionManager.getSessionId()
  const provider = event.model?.provider
  const model = event.model?.id
  if (typeof id !== 'string' || id === '') return null
  if (typeof provider !== 'string' || provider === '') return null
  if (typeof model !== 'string' || model === '') return null
  return {
    hook_event_name: 'ModelSelected',
    session_id: id,
    provider_id: session !== null && provider === session.name ? session.reportedAs : provider,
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

export default function hoot(pi: PiApi): void {
  const env = process.env
  const session = registerSessionProvider(pi, env[HOOT_PI_PROVIDER])
  const node = env.HOOT_NODE
  const cli = env.HOOT_CLI
  if (!node || !cli || !env.HOOT_SOCKET || !env.HOOT_SESSION_ID) return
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
      const report = modelReport(event, context, session)
      if (report !== null) send(node, cli, report)
    } catch {
      // The chat goes on with the model it had.
    }
  })
}
