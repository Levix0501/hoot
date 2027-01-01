import { spawn } from 'node:child_process'
import readline from 'node:readline'
import * as acp from '@agentclientprotocol/sdk'
import type { AgentLaunchOptions, AgentModelOption } from '../../shared/agents'
import { fieldsOf, listOf, textOf } from '../../shared/conversation-parts'
import { GROK_EFFORTS } from '../../shared/providers'
import { envVariable, setEnvVariable, type Env } from '../env/env'
import { commandProgram } from '../tools/command-program'

/** How long Grok Build may take to list its models. */
const MODELS_TIMEOUT_MS = 20_000

/** Where Grok Build reads settings from its environment, as JSON. */
const CONFIG_ENV = 'GROK_CONFIG'

/** The key Grok Build may be given in its environment, besides the one Hoot gives a provider. */
const API_KEY_ENVS = ['XAI_API_KEY', 'GROK_CODE_XAI_API_KEY'] as const

/** The settings of Grok Build that are there when `env` says nothing of them, its own updater off. */
const NO_AUTO_UPDATE = { cli: { auto_update: false } }

/**
 * An environment in which Grok Build does not update itself: it reads
 * whether it is to from `GROK_CONFIG`, which Hoot merges its setting into
 * where the user set any.
 */
export function withoutGrokUpdates(env: Env): Env {
  return withGrokConfig(env, NO_AUTO_UPDATE)
}

/** A copy of `env` with `GROK_CONFIG` merged with `settings`, its sections deep-merged, one level. */
export function withGrokConfig(env: Env, settings: Record<string, unknown>): Env {
  const copy = { ...env }
  const configured = envVariable(copy, CONFIG_ENV)
  let existing: Record<string, unknown> = {}
  if (configured !== undefined && configured.trim() !== '') {
    try {
      const parsed: unknown = JSON.parse(configured)
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        existing = parsed as Record<string, unknown>
      }
    } catch {
      // Text that is no JSON is Hoot's to replace.
    }
  }
  const merged: Record<string, unknown> = { ...existing }
  for (const [key, value] of Object.entries(settings)) {
    const before = merged[key]
    if (
      typeof value === 'object' &&
      value !== null &&
      !Array.isArray(value) &&
      typeof before === 'object' &&
      before !== null &&
      !Array.isArray(before)
    ) {
      merged[key] = {
        ...(before as Record<string, unknown>),
        ...(value as Record<string, unknown>),
      }
    } else {
      merged[key] = value
    }
  }
  setEnvVariable(copy, CONFIG_ENV, JSON.stringify(merged))
  return copy
}

/** The models, default and context windows that Grok Build's model state tells of. */
export interface GrokModelState {
  /** The models it offers, in its order. */
  models: AgentModelOption[]
  /** The model it starts sessions with; `null` where it names none. */
  currentModelId: string | null
  /** The effort levels of the model sessions start with. */
  defaultEfforts: string[]
  /** The effort level the agent starts its default model at; `null` where it names none. */
  defaultEffort: string | null
  /** The context window of each model, in tokens, by the model's id. */
  contextWindows: Record<string, number>
}

/** A positive number in a field, or `null` where there is none. */
function positiveOf(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null
}

/** One of Grok Build's effort levels as its metadata lists it: a string, or an object naming it. */
function effortOf(entry: unknown): { value: string; isDefault: boolean } | null {
  if (typeof entry === 'string') return { value: entry, isDefault: false }
  const fields = fieldsOf(entry)
  const value =
    textOf(fields.id) || textOf(fields.value) || textOf(fields.name) || textOf(fields.label)
  return value === '' ? null : { value, isDefault: fields.default === true }
}

/**
 * The models Grok Build offers, as its model state tells of them: its
 * `availableModels` (or `models`), the model it starts sessions with, and,
 * for each model, the effort levels its `_meta` gives it. A model that says
 * it thinks but lists no levels is taken to take them all (see `GROK_EFFORTS`).
 */
export function grokModelsOf(modelState: unknown): GrokModelState {
  const outer = fieldsOf(modelState)
  const state =
    Array.isArray(outer.availableModels) || Array.isArray(outer.models)
      ? outer
      : fieldsOf(outer.result ?? outer)
  const listed = Array.isArray(state.availableModels)
    ? listOf(state.availableModels)
    : listOf(state.models)
  const models: AgentModelOption[] = []
  const contextWindows: Record<string, number> = {}
  const defaults = new Map<string, string | null>()
  for (const entry of listed) {
    const id = textOf(entry.modelId) || textOf(entry.id) || textOf(entry.value)
    if (id === '' || models.some((model) => model.value === id)) continue
    const meta = fieldsOf(entry['_meta'])
    const label = textOf(entry.name) || textOf(entry.label) || id
    const listedEfforts = (
      Array.isArray(meta.reasoningEfforts) || Array.isArray(entry.reasoningEfforts)
        ? (meta.reasoningEfforts ?? entry.reasoningEfforts)
        : []
    ) as unknown[]
    const parsed = listedEfforts.map(effortOf).filter((effort) => effort !== null)
    const offered: string[] =
      parsed.length > 0
        ? GROK_EFFORTS.filter((level) => parsed.some(({ value }) => value === level))
        : meta.supportsReasoningEffort === true || entry.supportsReasoningEffort === true
          ? [...GROK_EFFORTS]
          : []
    const chosen = parsed.find(({ isDefault }) => isDefault)?.value
    const effort = chosen !== undefined && offered.includes(chosen) ? chosen : null
    models.push({ value: id, label, efforts: offered })
    defaults.set(id, effort)
    const context = positiveOf(
      meta.contextWindow ??
        entry.contextWindow ??
        meta.totalContextTokens ??
        entry.totalContextTokens,
    )
    if (context !== null) contextWindows[id] = context
  }
  const currentModelId = textOf(state.currentModelId) || textOf(state.current_model_id) || null
  const current = models.find((model) => model.value === currentModelId)
  return {
    models,
    currentModelId,
    defaultEfforts: current?.efforts ?? [],
    defaultEffort: currentModelId === null ? null : (defaults.get(currentModelId) ?? null),
    contextWindows,
  }
}

/** A connection to a Grok Build agent, as Hoot asks it for its models and then ends it. */
export interface GrokProbeConnection {
  request(method: string, params?: Record<string, unknown>): Promise<unknown>
  close(): void
}

/** What a probe of an agent runs, and where. */
export interface GrokProbeSpec {
  file: string
  args: string[]
  env: Env
  cwd: string
}

/** Talks to a run of Grok Build over its standard input and output, as a client for the Agent Client Protocol. */
export type GrokProbe = (spec: GrokProbeSpec) => Promise<GrokProbeConnection>

/**
 * Starts Grok Build as a server for the protocol and talks JSON-RPC to it,
 * a message on a line. A run that ends or cannot be started fails what waits
 * for it.
 */
function connectGrok(spec: GrokProbeSpec): Promise<GrokProbeConnection> {
  return new Promise((resolve) => {
    const windows = process.platform === 'win32'
    const child = spawn(spec.file, spec.args, {
      cwd: spec.cwd,
      env: spec.env,
      stdio: ['pipe', 'pipe', 'ignore'],
      detached: !windows,
      windowsHide: true,
    })
    let nextId = 0
    let isClosed = false
    const pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>()
    const failAll = (error: Error) => {
      for (const { reject } of pending.values()) reject(error)
      pending.clear()
    }
    const send = (message: Record<string, unknown>) => {
      if (child.stdin === null || child.stdin.destroyed) return
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
    }
    child.stdin?.on('error', () => {})
    readline.createInterface({ input: child.stdout! }).on('line', (line) => {
      let message: Record<string, unknown>
      try {
        const parsed: unknown = JSON.parse(line)
        if (typeof parsed !== 'object' || parsed === null) return
        message = parsed as Record<string, unknown>
      } catch {
        return
      }
      if (typeof message.method === 'string') {
        // A request from the agent, which this probe does not take.
        if (message.id !== undefined && message.id !== null) {
          send({
            id: message.id,
            error: { code: -32601, message: `No ${message.method}` },
          })
        }
        return
      }
      const id = typeof message.id === 'number' ? message.id : null
      const entry = id === null ? undefined : pending.get(id)
      if (entry === undefined || id === null) return
      pending.delete(id)
      if (message.error !== undefined) {
        const error = fieldsOf(message.error)
        entry.reject(new Error(textOf(error.message) || 'Grok Build refused it'))
      } else {
        entry.resolve(message.result ?? {})
      }
    })
    child.on('error', (error) => {
      isClosed = true
      failAll(error)
    })
    child.on('close', () => {
      isClosed = true
      failAll(new Error('Grok Build ended'))
    })
    const close = () => {
      if (isClosed) return
      isClosed = true
      failAll(new Error('The probe ended'))
      child.stdin?.end()
      const kill = () => {
        try {
          if (windows || child.pid === undefined) child.kill('SIGKILL')
          else process.kill(-child.pid, 'SIGKILL')
        } catch {
          // It has ended.
        }
      }
      setTimeout(kill, 200).unref()
    }
    resolve({
      request: (method, params = {}) => {
        if (isClosed) return Promise.reject(new Error('Grok Build ended'))
        const id = (nextId += 1)
        return new Promise((settle, reject) => {
          pending.set(id, { resolve: settle, reject })
          send({ id, method, params })
        })
      },
      close,
    })
  })
}

/**
 * What Grok Build says of its models over the protocol, without starting a
 * session: `initialize` and its `_meta.modelState`, `x.ai/auth/info` for
 * whether it is signed in, and `x.ai/models/list` where the model state
 * names no model.
 */
async function probeGrokModels(
  probe: GrokProbe,
  spec: GrokProbeSpec,
  env: Env,
  platform: NodeJS.Platform,
  closed: { connection: GrokProbeConnection | null },
): Promise<AgentLaunchOptions | null> {
  let connection: GrokProbeConnection
  try {
    connection = await probe(spec)
  } catch {
    return null
  }
  closed.connection = connection
  try {
    const initialized = fieldsOf(
      await connection.request(acp.methods.agent.initialize, {
        protocolVersion: acp.PROTOCOL_VERSION,
        clientCapabilities: {},
      }),
    )
    const info = await connection.request('_x.ai/auth/info', {}).catch(() => null)
    const auth = info === null ? null : fieldsOf(info)
    const hasKey = API_KEY_ENVS.some((name) => (envVariable(env, name, platform) ?? '') !== '')
    const signedOut = auth !== null && auth.methodId === null && !hasKey
    if (signedOut) {
      // Grok Build lists built-in defaults even while signed out; report none so Hoot
      // shows the signed-out prompt and probes again once the user signs in.
      return {
        models: [],
        defaultEfforts: [],
        defaultModel: null,
        defaultEffort: null,
        signedOut: true,
      }
    }
    let state = grokModelsOf(fieldsOf(initialized['_meta']).modelState)
    if (state.models.length === 0) {
      const listed = await connection.request('_x.ai/models/list', {}).catch(() => null)
      if (listed !== null) {
        const more = grokModelsOf(listed)
        if (more.models.length > 0) state = more
      }
    }
    if (state.models.length === 0) return null
    return {
      models: state.models,
      defaultEfforts: state.defaultEfforts,
      defaultModel:
        state.currentModelId === null
          ? null
          : { value: state.currentModelId, source: 'config.toml' },
      defaultEffort:
        state.defaultEffort === null ? null : { value: state.defaultEffort, source: 'config.toml' },
      signedOut: false,
    }
  } catch {
    return null
  } finally {
    connection.close()
  }
}

/**
 * The models Grok Build offers the xAI account or key it is signed in with,
 * as a short run of `grok agent --no-leader stdio` lists them (see
 * `probeGrokModels`), with its own updater off. It starts no session, so it
 * writes nothing of the conversation. It lists none while it is signed in to
 * no account and has no key, which Hoot shows as signed out.
 */
export async function readGrokLaunchOptions(options: {
  command: string
  env: Env
  home: string
  platform?: NodeJS.Platform
  probe?: GrokProbe
}): Promise<AgentLaunchOptions> {
  const none: AgentLaunchOptions = {
    models: [],
    defaultEfforts: [],
    defaultModel: null,
    defaultEffort: null,
    signedOut: false,
  }
  const platform = options.platform ?? process.platform
  const env = withoutGrokUpdates(options.env)
  const program = await commandProgram(options.command, env, platform).catch(() => null)
  if (program === null) return none
  const probe = options.probe ?? connectGrok
  const closed: { connection: GrokProbeConnection | null } = { connection: null }
  const reading = probeGrokModels(
    probe,
    {
      file: program.file,
      args: [...program.args, 'agent', '--no-leader', 'stdio'],
      env,
      cwd: options.home,
    },
    options.env,
    platform,
    closed,
  )
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      try {
        closed.connection?.close()
      } catch {
        // It has ended.
      }
      resolve(null)
    }, MODELS_TIMEOUT_MS)
    timer.unref?.()
  })
  const result = await Promise.race([reading.catch(() => null), timeout])
  clearTimeout(timer)
  try {
    closed.connection?.close()
  } catch {
    // It has ended.
  }
  return result ?? none
}
