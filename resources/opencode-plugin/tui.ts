// Hoot's plugin for OpenCode 2, which tells Hoot which conversation each message
// the user sends in an OpenCode session of Hoot's goes to, and the model the
// user picks in it, as with /models, whose provider Hoot shows. Hoot gives it to
// every OpenCode session it starts, in the session's OPENCODE_CLI_CONFIG_CONTENT,
// and OpenCode's terminal interface runs it in the session's own process,
// TypeScript and all. It reports a message by running hoot's `hook` command
// with Hoot's own executable, as hoot's launchers run hoot, with the input a
// Codex hook gives it. In a session with a chat view, it also writes where the
// next message goes, as JSON, to the file HOOT_OPENCODE_SHOWN names, which
// Hoot reads as it sends one from there, and goes to the conversation Hoot
// began for it. It shows nothing and changes nothing else in OpenCode: in an
// OpenCode Hoot did not start, it does nothing at all.
import { spawn } from 'node:child_process'
import { renameSync, writeFileSync } from 'node:fs'

/**
 * The variable Hoot sets in the environment of the OpenCode sessions it
 * starts, and of no other session, for this plugin: `HOOT_OPENCODE_PLUGIN`
 * in `HOOT_ENV`.
 */
export const HOOT_OPENCODE_PLUGIN = 'HOOT_OPENCODE_PLUGIN'

/** The variable that names the file for what the terminal is at, `HOOT_OPENCODE_SHOWN` in `HOOT_ENV`. */
export const HOOT_OPENCODE_SHOWN = 'HOOT_OPENCODE_SHOWN'

/**
 * How long OpenCode has to draw what changed before the plugin looks: it
 * tells no plugin which agent the user picked, which only its screen says.
 */
const DRAWN_MS = 120

/** What the plugin reads of an event of OpenCode's server. */
export interface OpenCodeEvent {
  readonly type: string
  /** Where it happened. */
  readonly location?: { readonly directory?: string }
  readonly data?: {
    readonly sessionID?: string
    readonly item?: { readonly type?: string }
    /** For a model picked, that model and its provider. */
    readonly model?: { readonly id?: string; readonly providerID?: string }
    /** For a conversation begun, what who began it noted of it. */
    readonly metadata?: { readonly hootSession?: unknown }
  }
}

/** What the plugin reads of a conversation, which OpenCode calls a session. */
interface Conversation {
  /** The conversation it is a subagent's in, which the user sends no message in itself. */
  readonly parentID?: string
  /** The folder OpenCode records it in. */
  readonly location?: { readonly directory?: string }
}

/** Where OpenCode works, as it names it. */
interface Place {
  readonly directory: string
}

/** What OpenCode has drawn, as far as the plugin reads it. */
export interface Drawn {
  /** What it says, for a text and for an editor. */
  readonly plainText?: string
  /** Only an editor has it. */
  readonly insertText?: unknown
  getChildren?(): readonly Drawn[]
}

/** What the plugin reads of the context OpenCode sets it up with. */
export interface PluginContext {
  readonly data: {
    listen(handler: (event: { readonly details: OpenCodeEvent }) => void): () => void
    readonly session: { get(sessionID: string): Conversation | undefined }
    readonly location: {
      readonly agent: { list(place?: Place): readonly { readonly id: string }[] | undefined }
    }
  }
  /** Where the next message is about. */
  readonly location: Place | undefined
  readonly renderer: { readonly root: Drawn }
  /** Runs `keys` again each time what it read of this context is another. */
  readonly keymap: { layer(keys: () => { mode: 'global'; commands: [] }): void }
  readonly ui: {
    readonly router: {
      current(): { readonly type: string; readonly sessionID?: string }
      navigate(to: { type: 'session'; sessionID: string }): void
    }
    /** The model of the next message, `undefined` before OpenCode knows it. */
    readonly model: { current(): PickedModel | undefined }
  }
}

interface PickedModel {
  readonly providerID: string
  readonly modelID: string
  readonly variant?: string
}

/** What tells hoot's `hook` command of a message, as the input of a Codex hook does. */
export interface MessageReport {
  readonly hook_event_name: 'UserPromptSubmit'
  /** The conversation the message went to. */
  readonly session_id: string
  /** The folder of that conversation. */
  readonly cwd?: string
}

/**
 * What tells Hoot of the conversation a message went to, for an event of
 * OpenCode's server that tells of one the user sent, in the conversation this
 * session's OpenCode shows: OpenCode's background server sends every window
 * the events of all of them, and the window a message comes from is the one
 * that shows its conversation as the event comes. With the folder OpenCode
 * records the conversation in, or else the one the event names. `null` for
 * any other event, and for a message in a subagent's conversation.
 */
export function messageReport(context: PluginContext, event: OpenCodeEvent): MessageReport | null {
  if (event.type !== 'session.inbox.enqueued' || event.data?.item?.type !== 'user') return null
  const sessionID = event.data.sessionID
  if (typeof sessionID !== 'string' || sessionID === '') return null
  const route = context.ui.router.current()
  if (route.type !== 'session' || route.sessionID !== sessionID) return null
  const conversation = context.data.session.get(sessionID)
  if (conversation?.parentID) return null
  const folder = conversation?.location?.directory ?? event.location?.directory
  return {
    hook_event_name: 'UserPromptSubmit',
    session_id: sessionID,
    ...(typeof folder === 'string' && folder !== '' ? { cwd: folder } : {}),
  }
}

/** What tells hoot's `hook` command of a model picked in a conversation, with its provider. */
export interface ModelReport {
  readonly hook_event_name: 'ModelSelected'
  readonly session_id: string
  readonly provider_id: string
  readonly model_id: string
}

/**
 * What tells Hoot of the model the user picked in the conversation this
 * session's OpenCode shows, as `/models` picks one, for an event of OpenCode's
 * server that tells of it: as with messages, every window gets the events of
 * all of them. `null` for any other event.
 */
export function modelReport(context: PluginContext, event: OpenCodeEvent): ModelReport | null {
  if (event.type !== 'session.model.selected') return null
  const sessionID = event.data?.sessionID
  const providerID = event.data?.model?.providerID
  const modelID = event.data?.model?.id
  if (typeof sessionID !== 'string' || sessionID === '') return null
  if (typeof providerID !== 'string' || providerID === '') return null
  if (typeof modelID !== 'string' || modelID === '') return null
  const route = context.ui.router.current()
  if (route.type !== 'session' || route.sessionID !== sessionID) return null
  return {
    hook_event_name: 'ModelSelected',
    session_id: sessionID,
    provider_id: providerID,
    model_id: modelID,
  }
}

/** Where the next message goes, as Hoot reads it (see `OpenCodeShown` there). */
export interface Shown {
  /** The conversation; `null` where the message begins one. */
  readonly conversation: string | null
  readonly folder: string | null
  /** The agent and the model picked for it; `null` where the plugin cannot tell. */
  readonly agent: string | null
  readonly model: {
    readonly providerID: string
    readonly id: string
    readonly variant?: string
  } | null
}

/** The first text drawn in `node`; empty for none. */
function firstText(node: Drawn | undefined): string {
  if (typeof node?.plainText === 'string') return node.plainText.trim()
  for (const child of node?.getChildren?.() ?? []) {
    const text = firstText(child)
    if (text !== '') return text
  }
  return ''
}

/** The one of `agents` the next message goes to: its name is drawn first of all below the editor of that. */
function drawnAgent(node: Drawn, agents: readonly string[]): string | null {
  const children = node.getChildren?.() ?? []
  for (const [index, child] of children.entries()) {
    if (typeof child.insertText === 'function') {
      const name = firstText(children[index + 1]).toLowerCase()
      const agent = agents.find((id) => id.toLowerCase() === name)
      if (agent !== undefined) return agent
    }
    const agent = drawnAgent(child, agents)
    if (agent !== null) return agent
  }
  return null
}

/**
 * Where the next message goes, as OpenCode shows it: for a conversation of a
 * subagent's, which takes none, to the one that has it. `null` for a page
 * that says nothing of it, such as another plugin's.
 */
export function shownNow(context: PluginContext): Shown | null {
  const route = context.ui.router.current()
  if (route.type !== 'session' && route.type !== 'home') return null
  const folder = context.location?.directory ?? null
  let conversation = (route.type === 'session' && route.sessionID) || null
  let isSubagents = false
  for (;;) {
    const parent =
      conversation === null ? undefined : context.data.session.get(conversation)?.parentID
    if (!parent) break
    conversation = parent
    isSubagents = true
  }
  if (isSubagents) return { conversation, folder, agent: null, model: null }
  const { agent } = context.data.location
  const agents = (agent.list(context.location) ?? agent.list() ?? []).map(({ id }) => id)
  const model = context.ui.model.current()
  return {
    conversation,
    folder,
    agent: drawnAgent(context.renderer.root, agents),
    model: model
      ? {
          providerID: model.providerID,
          id: model.modelID,
          ...(model.variant ? { variant: model.variant } : {}),
        }
      : null,
  }
}

/** Writes where the next message goes to `file`, now and each time the user goes or picks something else. */
function tellShown(context: PluginContext, file: string): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  let told = ''
  const tell = () => {
    try {
      const shown = JSON.stringify(shownNow(context))
      if (shown === 'null' || shown === told) return
      // Never half of it where Hoot reads.
      writeFileSync(`${file}.new`, shown)
      renameSync(`${file}.new`, file)
      told = shown
    } catch {
      // The next change is told again; until then, Hoot goes by what it knows.
    }
  }
  context.keymap.layer(() => {
    context.ui.router.current()
    context.ui.model.current()
    clearTimeout(timer)
    timer = setTimeout(tell, DRAWN_MS)
    return { mode: 'global', commands: [] }
  })
  return () => clearTimeout(timer)
}

/** Goes to the conversation an event tells of where Hoot began it for this session, while no other is shown. */
function followHoot(context: PluginContext, { type, data }: OpenCodeEvent, session: string): void {
  if (type !== 'session.created' || data?.metadata?.hootSession !== session) return
  if (typeof data.sessionID !== 'string' || context.ui.router.current().type !== 'home') return
  context.ui.router.navigate({ type: 'session', sessionID: data.sessionID })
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

export default {
  id: 'hoot',
  setup(context: PluginContext): (() => void) | undefined {
    const env = process.env
    const node = env.HOOT_NODE
    const cli = env.HOOT_CLI
    if (env[HOOT_OPENCODE_PLUGIN] !== '1' || !node || !cli) return undefined
    const session = env.HOOT_SESSION_ID
    if (!env.HOOT_SOCKET || !session) return undefined
    const file = env[HOOT_OPENCODE_SHOWN]
    const stops: (() => void)[] = []
    // An OpenCode whose plugins work otherwise takes neither: Hoot reads its records instead.
    try {
      if (file) stops.push(tellShown(context, file))
    } catch {
      // Hoot goes by the messages alone.
    }
    try {
      const stopListening = context.data.listen(({ details }) => {
        try {
          if (file) followHoot(context, details, session)
          const report = messageReport(context, details) ?? modelReport(context, details)
          if (report !== null) send(node, cli, report)
        } catch {
          // Hoot learns no conversation from this message; OpenCode goes on as it would.
        }
      })
      stops.push(stopListening)
    } catch {
      // Hoot is told of no message.
    }
    return () => {
      for (const stop of stops) stop()
    }
  },
}
