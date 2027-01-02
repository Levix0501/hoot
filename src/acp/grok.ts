import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import * as acp from '@agentclientprotocol/sdk'
import type { AcpSession } from '../shared/acp-session'
import type {
  ChatViewAnswer,
  ChatViewAsk,
  ChatViewCommand,
  ChatViewRow,
  ChatViewSendHow,
  ChatViewSteerResult,
  ChatViewToolResult,
} from '../shared/chat-view'
import { withPictures } from '../shared/chat-view-pictures'
import { fieldsOf, listOf, pictured, plain, shortened, textOf } from '../shared/conversation-parts'
import {
  grokAnswer,
  grokAskCard,
  grokEditsOf,
  grokPlanFeedback,
  grokToolName,
  type GrokAskUserResponse,
  type GrokDiff,
  type GrokExitPlanResponse,
  type GrokPermissionResponse,
} from '../shared/grok-conversation'
import { issueMediaPathType } from '../shared/issue-media'
import { grokModelOfKey } from '../shared/providers'
import { startAgent, type Agent, type AgentEnd, type AgentListener } from './agent'
import type { Conversation } from './conversation'
import type { Picture, Session } from './session'

/** How long a turn may take to end once it is cancelled. */
const STOP_MS = 2_000

/** The modes of a Grok Build session, in the order its mode menu goes through them. */
const MODES = ['default', 'auto', 'bypassPermissions', 'plan'] as const

type ManagedMode = (typeof MODES)[number]

type PlanExitMode = Exclude<ManagedMode, 'plan'>

/** Whether a value is one of the modes Grok Build's plan card offers to go on with. */
function isGrokPlanMode(value: unknown): value is PlanExitMode {
  return value === 'default' || value === 'auto' || value === 'bypassPermissions'
}

/** The config options of Grok Build that hold a choice, by the names Hoot's slash commands give them. */
const CHOICES = { model: 'model', effort: 'reasoning_effort' } as const

type Choice = 'model' | 'effort' | 'mode'

function choiceOf(name: string | undefined): Choice | undefined {
  return name === 'model' || name === 'effort' || name === 'mode' ? name : undefined
}

/** A selectable value of an ACP config option, flattened across any groups. */
interface ConfigValue {
  value: string
  name: string
  description: string
  group: acp.SessionConfigSelectGroup | null
}

function valuesOf(option: acp.SessionConfigOption | undefined): ConfigValue[] {
  if (option?.type !== 'select') return []
  const valueIn =
    (group: ConfigValue['group']) =>
    ({ value, name, description }: acp.SessionConfigSelectOption): ConfigValue => ({
      value,
      name,
      description: description ?? '',
      group,
    })
  return option.options.flatMap((each) =>
    'options' in each ? each.options.map(valueIn(each)) : [valueIn(null)(each)],
  )
}

/** The value a choice has now; `null` for none. */
function currentOf(option: acp.SessionConfigOption | undefined): string | null {
  return option?.type === 'select' ? option.currentValue : null
}

/** Something waiting for the user's answer (a permission request, an extension request or a local choice). */
interface Pending {
  isChoice: boolean
  answer(answer: ChatViewAnswer): void
  /** What the user wrote on a plan, in place of an answer to it. */
  feedback?(words: string): void
}

/** A queued user message waiting for the session to open or the current turn to end. */
interface QueuedMessage {
  text: string
  pictures: readonly string[]
}

/** Tracked metadata for an in-flight or completed tool call. */
interface TrackedCall {
  name: string
  title: string
  kind: string
  input: Record<string, unknown>
  emittedUse: boolean
  emittedResult: boolean
}

/** Buffered chunk accumulated while `session/load` replays conversation history. */
interface ReplayBuffer {
  role: 'user' | 'thought' | 'assistant'
  messageId: string | null
  text: string
}

/** Error notice row; empty when `text` is blank. */
function errorRow(id: string, text: string): ChatViewRow[] {
  return text.trim() === '' ? [] : [{ id, role: 'notice', text, level: 'error' }]
}

/** Extracts text from an ACP content block, if it is a text block. */
function blockText(content: acp.ContentBlock | undefined): string {
  return content?.type === 'text' ? content.text : ''
}

/** Extracts fallback output text from `rawOutput` when `content` has no text blocks. */
function rawOutputText(rawOutput: unknown): string {
  if (typeof rawOutput === 'string') return rawOutput
  const fields = fieldsOf(rawOutput)
  return textOf(fields.output) || textOf(fields.error) || textOf(fields.message)
}

/** A positive number in a field, or `null` where there is none. */
function positiveNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null
}

/** A non-negative integer token count, or `0` where there is none. */
function tokenCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0
}

/** Structured answers Grok Build attaches to an `AskUserQuestion` tool call's `rawOutput`. */
function rawUserAnswers(rawOutput: Record<string, unknown>): Record<string, string[]> | null {
  const answered = fieldsOf(rawOutput.UserAnswered)
  if (!Array.isArray(answered.answers)) return null
  const out: Record<string, string[]> = {}
  for (const item of listOf(answered.answers)) {
    const question = textOf(item.question)
    if (question === '') continue
    const picked = Array.isArray(item.picked)
      ? item.picked.map(textOf).filter(Boolean)
      : textOf(item.picked) !== ''
        ? [textOf(item.picked)]
        : []
    out[question] = picked
  }
  return Object.keys(out).length > 0 ? out : null
}

/** The `_meta` of an object, as the protocol and Grok Build's extensions keep it. */
function metaOf(value: unknown): Record<string, unknown> {
  return fieldsOf(fieldsOf(value)['_meta'])
}

/** A method's name without the leading underscore Grok Build's extensions may put on it. */
function stripUnderscore(name: string): string {
  return name.startsWith('_') ? name.slice(1) : name
}

/** Whether an error says the agent has no `session/load`, which `session/resume` takes instead. */
function withoutLoad(error: unknown): boolean {
  const words = error instanceof Error ? error.message : String(error)
  return /method not found|not supported|unsupported|unknown method|-32601|\bsession\/load\b/i.test(
    words,
  )
}

/**
 * The method and params of a request or notification of Grok Build's
 * extensions, as the agent sends them: either direct, as
 * `x.ai/ask_user_question` or `_x.ai/ask_user_question`, or wrapped, with the
 * method and params in the params (`{ method: 'x.ai/…', params: { … } }`).
 * The method's leading underscore is dropped either way.
 */
export function normalizeGrokExt(
  method: string,
  rawParams: unknown,
): { method: string; params: Record<string, unknown> } {
  const raw = fieldsOf(rawParams)
  const inner = raw.params
  if (
    typeof raw.method === 'string' &&
    typeof inner === 'object' &&
    inner !== null &&
    !Array.isArray(inner)
  ) {
    return { method: stripUnderscore(raw.method), params: fieldsOf(inner) }
  }
  return { method: stripUnderscore(method), params: raw }
}

/**
 * A session with Grok Build over its Agent Client Protocol stdio server
 * (`grok agent --no-leader stdio`): streams thoughts, messages, tool calls,
 * diffs, images, slash commands, permission requests and Grok Build's own
 * extension requests (`x.ai/ask_user_question`, `x.ai/exit_plan_mode`) into
 * Hoot's conversation and chat view.
 */
export class GrokSession implements Session {
  /** Settles once the agent has exited. */
  readonly ended: Promise<AgentEnd>
  private readonly agent: Agent
  private id = ''
  private options: readonly acp.SessionConfigOption[] = []
  private slashCommands: readonly ChatViewCommand[] = []
  /** Serializes config option updates and mode switches so concurrent changes do not race. */
  private picking: Promise<void> = Promise.resolve()
  /** True while `session/load` is replaying historical `session/update` notifications. */
  private loading = false
  private replay: ReplayBuffer | null = null
  /** Tracks the `messageId` of the currently streaming assistant answer chunk. */
  private liveMessageId: string | null = null
  private isPrompting = false
  /** Whether the running turn was cancelled by a hook that denied it, rather than by the user. */
  private deniedTurn = false
  private cameToRest = () => {}
  private readonly held: QueuedMessage[] = []
  private readonly calls = new Map<string, TrackedCall>()
  private readonly pictures = new Map<string, Picture[]>()
  private readonly pending = new Map<number, Pending>()
  private lastId = 0
  /** The permission mode Hoot keeps for the session. */
  private mode: ManagedMode = 'default'
  /** The mode the session was in before it entered plan mode, to go back to. */
  private beforePlan: PlanExitMode | null = null
  /** The modes the agent's own `mode` config option offers, where it has one with all of Hoot's permission modes. */
  private nativeModes: ManagedMode[] | null = null
  /** The context window of each model, by the agent's id of it. */
  private readonly contexts = new Map<string, number>()
  private currentModelId: string | null = null

  /**
   * `sent` reports the conversation id each message goes to, and `picked`
   * reports a model chosen mid-session via `/model` or the chat view's picker.
   */
  constructor(
    private readonly given: AcpSession,
    private readonly conversation: Conversation,
    private readonly sent: (conversation: string) => void,
    private readonly picked: (conversation: string, model: string) => void,
  ) {
    this.mode = given.skipsPermissions === true ? 'bypassPermissions' : 'default'
    const listener: AgentListener = {
      updated: (update) => this.updated(update),
      asked: (request, withdrawn) => this.permission(request, withdrawn),
      extRequested: (method, params, withdrawn) => this.extRequested(method, params, withdrawn),
      extNotified: (method, params) => this.extNotified(method, params),
      told: () => {},
    }
    this.agent = startAgent(given.file, given.args, listener, { ipc: false })
    this.ended = this.agent.ended
    if (given.message !== null) void this.send(given.message)
  }

  /** Connects to the agent, creates or loads the conversation, and applies model, effort and mode. */
  async open(): Promise<void> {
    const { agent, given, conversation } = this
    const initialized = fieldsOf(
      await agent.request(acp.methods.agent.initialize, {
        protocolVersion: acp.PROTOCOL_VERSION,
        clientCapabilities: {},
      }),
    )
    this.readContexts(metaOf(initialized).modelState)
    // A session of a provider of the user's carries its own key and asks no account.
    if (given.provider === null) await this.authenticate(initialized.authMethods)
    const place: acp.NewSessionRequest = {
      cwd: process.cwd(),
      mcpServers: [],
      ...(this.mode === 'bypassPermissions' && { _meta: { yoloMode: true } }),
    }
    if (given.conversation === null) {
      const begun = await agent.request(acp.methods.agent.session.new, place)
      this.id = begun.sessionId
      this.options = begun.configOptions ?? []
    } else {
      this.id = given.conversation
      this.loading = true
      try {
        let loaded: acp.LoadSessionResponse | undefined
        try {
          loaded = (await agent.request(acp.methods.agent.session.load, {
            sessionId: this.id,
            ...place,
          })) as acp.LoadSessionResponse | undefined
        } catch (error) {
          if (!withoutLoad(error)) throw error
          loaded = (await agent.request(acp.methods.agent.session.resume, {
            sessionId: this.id,
            ...place,
          })) as acp.LoadSessionResponse | undefined
        }
        this.flushReplay()
        this.options = loaded?.configOptions ?? []
      } finally {
        this.loading = false
        this.replay = null
      }
    }
    this.detectNativeModes()
    if (
      given.conversation !== null &&
      this.mode === 'bypassPermissions' &&
      this.nativeModes === null
    ) {
      // Loaded or resumed sessions may not read `_meta.yoloMode`, so apply it explicitly.
      await this.notifyYolo('bypassPermissions').catch(() => {})
    }
    // Apply model first, then thinking level, so the offered levels match the chosen model.
    const modelPicked = given.model === null ? true : await this.pickModel(given.model, true)
    if (modelPicked && given.effort !== null) {
      const offered = valuesOf(this.option(CHOICES.effort))
      if (offered.some(({ value }) => value === given.effort)) {
        await this.pickIfDifferent(CHOICES.effort, given.effort, false)
      }
    }
    this.syncSettings()
    conversation.isOpen = true
    const held = this.held.splice(0)
    this.showWaiting()
    for (const item of held) await this.send(item.text, item.pictures)
  }

  async send(
    text: string,
    pictures: readonly string[] = [],
    how?: ChatViewSendHow,
  ): Promise<boolean> {
    if (!this.conversation.isOpen) {
      this.held.push({ text, pictures })
      this.showWaiting()
      return true
    }
    const trimmed = text.trim()
    const commandMatch = /^\/([\w-]+)(?:\s+([\s\S]+))?$/.exec(trimmed)
    const commandName = commandMatch?.[1]
    const commandArg = commandMatch?.[2]?.trim()
    const [ask] = this.conversation.asks
    // Typing text while an ask waits settles that ask first; text on a plan asks for changes to it.
    if (ask !== undefined && choiceOf(commandName) === undefined) {
      const kind = grokAskCard(ask).kind
      if (kind === 'plan') {
        this.changePlan(ask, text)
        return true
      }
      const pending = this.pending.get(ask.id)
      const isChoiceAsk = pending?.isChoice === true
      // Cancelling the agent's own question ends its ask; the text goes on once the turn settles.
      const isGrokQuestion = !isChoiceAsk && kind === 'questions' && pending !== undefined
      if (isGrokQuestion) {
        this.held.push({ text, pictures })
        this.answer(ask, { allow: false })
        this.showWaiting()
        return true
      }
      this.answer(ask, { allow: false })
      if (!isChoiceAsk && this.isPrompting) {
        this.held.push({ text, pictures })
        this.showWaiting()
        return true
      }
    }
    await this.picking
    const choice = choiceOf(commandName)
    if (choice !== undefined && pictures.length === 0) {
      if (commandArg === undefined) this.choose(choice)
      else this.chooseInline(choice, commandArg)
      return true
    }
    this.sent(this.id)
    if (!this.isPrompting) void this.prompt(text, pictures)
    else if (how === 'steer') return (await this.steer(text, pictures)) !== 'refused'
    else {
      this.held.push({ text, pictures })
      this.showWaiting()
    }
    return true
  }

  async steer(text: string, pictures: readonly string[] = []): Promise<ChatViewSteerResult> {
    const at = this.held.findLastIndex((item) => withPictures(item.text, item.pictures) === text)
    const held = at === -1 ? { text, pictures } : this.held.splice(at, 1)[0]!
    this.showWaiting()
    if (!this.isPrompting) return (await this.send(held.text, held.pictures)) ? 'sent' : 'refused'
    const name = /^\/([\w-]+)(?:\s+([\s\S]+))?$/.exec(held.text.trim())?.[1]
    if (choiceOf(name) === undefined && name !== undefined) {
      this.held.push(held)
      this.showWaiting()
      return 'queued'
    }
    try {
      const content = await this.promptBlocks(held.text, held.pictures)
      const answer = fieldsOf(
        await this.agent.request('_x.ai/interject', {
          sessionId: this.id,
          text: held.text,
          content,
        }),
      )
      if (answer.status !== 'queued' && answer.status !== undefined) throw new Error('refused')
      const shown = withPictures(held.text, held.pictures)
      if (shown !== '') this.conversation.add([{ id: randomUUID(), role: 'user', text: shown }])
      return 'sent'
    } catch {
      return this.fallbackSteer(held.text, held.pictures)
    }
  }

  /** Stops the turn without giving the rest of the queue back, then sends this message. */
  private async fallbackSteer(
    text: string,
    pictures: readonly string[],
  ): Promise<ChatViewSteerResult> {
    const rest = this.held.splice(0)
    this.showWaiting()
    await this.agent.notify(acp.methods.agent.session.cancel, { sessionId: this.id })
    if (this.conversation.turn !== null) {
      await Promise.race([
        new Promise<void>((resolve) => {
          const before = this.cameToRest
          this.cameToRest = () => {
            before()
            resolve()
          }
        }),
        sleep(STOP_MS),
      ])
    }
    this.held.push(...rest)
    this.showWaiting()
    return (await this.send(text, pictures)) ? 'sent' : 'refused'
  }

  async stop(): Promise<string[]> {
    const unread = this.held.splice(0).map(({ text, pictures }) => withPictures(text, pictures))
    this.showWaiting()
    const rest = new Promise<void>((resolve) => {
      this.cameToRest = resolve
    })
    await this.agent.notify(acp.methods.agent.session.cancel, { sessionId: this.id })
    if (this.conversation.turn !== null) await Promise.race([rest, sleep(STOP_MS)])
    return unread
  }

  async retract(text: string): Promise<boolean> {
    const at = this.held.findLastIndex((item) => withPictures(item.text, item.pictures) === text)
    if (at === -1) return false
    this.held.splice(at, 1)
    this.showWaiting()
    return true
  }

  answer(ask: ChatViewAsk, answer: ChatViewAnswer): void {
    this.pending.get(ask.id)?.answer(answer)
  }

  changePlan(ask: ChatViewAsk, words: string): void {
    this.pending.get(ask.id)?.feedback?.(words)
  }

  async commands(): Promise<ChatViewCommand[]> {
    const own: ChatViewCommand[] = []
    for (const name of ['model', 'effort'] as const) {
      if (valuesOf(this.option(CHOICES[name])).length === 0) continue
      own.push({ name, description: this.given.words[name] })
    }
    const mode = this.option('mode')
    own.push({ name: 'mode', description: mode?.name ?? 'Mode' })
    const seen = new Set(own.map(({ name }) => name))
    return [...own, ...this.slashCommands.filter(({ name }) => !seen.has(name))]
  }

  async picture(call: string, index: number): Promise<Picture | null> {
    return this.pictures.get(call)?.[index] ?? null
  }

  async setModel(provider: string | null, model: string): Promise<boolean> {
    await this.picking
    // A session runs on one provider for all its life: the one its launch gave it.
    if (provider !== this.given.provider) return false
    const ok = await this.pickModel(model, true)
    if (ok) {
      const now = currentOf(this.option(CHOICES.model))
      this.picked(this.id, now === null ? model : this.modelReported(now))
      this.syncSettings()
    }
    return ok
  }

  async setEffort(effort: string): Promise<boolean> {
    await this.picking
    const ok = await this.pickIfDifferent(CHOICES.effort, effort, true)
    if (ok) this.syncSettings()
    return ok
  }

  async setMode(mode: string): Promise<boolean> {
    await this.picking
    if (!this.currentModes().includes(mode as ManagedMode)) return false
    return this.applyMode(mode as ManagedMode)
  }

  async compact(): Promise<boolean> {
    await this.picking
    this.conversation.isCompacting = true
    this.conversation.changed()
    try {
      await this.agent.request('_x.ai/compact_conversation', { sessionId: this.id })
      return true
    } catch {
      // An agent without the extension takes its own command instead.
      return this.send('/compact')
    } finally {
      this.conversation.isCompacting = false
      this.conversation.changed()
    }
  }

  quit(): void {
    this.agent.close()
  }

  private option(id: string): acp.SessionConfigOption | undefined {
    return this.options.find((option) => option.id === id)
  }

  /** What the agent is asked for its account, without any sign-in it would open in a browser. */
  private async authenticate(authMethods: unknown): Promise<void> {
    const methods = listOf(authMethods).map(
      (method) => textOf(method.id) || textOf(method.methodId),
    )
    const hasKey = ['XAI_API_KEY', 'GROK_CODE_XAI_API_KEY'].some(
      (name) => (process.env[name] ?? '') !== '',
    )
    const methodId =
      hasKey && methods.includes('xai.api_key')
        ? 'xai.api_key'
        : methods.includes('cached_token')
          ? 'cached_token'
          : null
    if (methodId === null) return
    try {
      await this.agent.request(acp.methods.agent.authenticate, { methodId })
    } catch {
      // What the session goes on to do says why it cannot.
    }
  }

  private detectNativeModes(): void {
    const values = valuesOf(this.option('mode')).map(({ value }) => value)
    if (!values.includes('bypassPermissions')) {
      this.nativeModes = null
      return
    }
    const offered = MODES.filter((mode) => values.includes(mode))
    this.nativeModes = offered.length > 0 ? offered : [...MODES]
    const current = currentOf(this.option('mode'))
    if (current !== null && (MODES as readonly string[]).includes(current)) {
      this.mode = current as ManagedMode
    }
  }

  /** The modes the mode menu offers, in its order. */
  private currentModes(): readonly ManagedMode[] {
    return this.nativeModes ?? MODES
  }

  private modelCandidates(model: string): string[] {
    const key = this.given.modelMap?.[model]
    return key !== undefined && key !== model ? [key, model] : [model]
  }

  /** A model value as Hoot names the model: without the key `grokModelKey` gave it. */
  private modelReported(value: string): string {
    const map = this.given.modelMap
    if (map !== undefined) {
      for (const [id, key] of Object.entries(map)) if (key === value) return id
    }
    return grokModelOfKey(value) ?? value
  }

  /**
   * Has the session run a model, by Hoot's id of it or by the key its
   * provider gave it. Tells whether it does.
   */
  private async pickModel(model: string, reportErrors: boolean): Promise<boolean> {
    const option = this.option(CHOICES.model)
    if (option === undefined) return true
    const candidates = this.modelCandidates(model)
    const current = currentOf(option)
    if (current !== null && candidates.includes(current)) return true
    const offered = valuesOf(option).map(({ value }) => value)
    if (offered.length === 0) {
      // Without credentials for any model, an agent may list none; it says so itself.
      return false
    }
    const value = candidates.find((candidate) => offered.includes(candidate)) ?? candidates[0]!
    return this.pickIfDifferent(CHOICES.model, value, reportErrors)
  }

  /** Applies an ACP config option if it differs from the current value. */
  private async pickIfDifferent(
    configId: string,
    value: string,
    reportErrors: boolean,
  ): Promise<boolean> {
    const option = this.option(configId)
    if (option === undefined) return false
    if (option.type === 'select' && option.currentValue === value) return true
    try {
      const { configOptions } = await this.agent.request(
        acp.methods.agent.session.setConfigOption,
        { sessionId: this.id, configId, value },
      )
      this.options = configOptions
      return true
    } catch (error) {
      if (reportErrors) this.showError(error)
      return false
    }
  }

  private showError(error: unknown): void {
    const text = error instanceof Error ? error.message : String(error)
    this.conversation.add(errorRow(randomUUID(), text))
  }

  /** Sets the session's mode, by the agent's own config option where it has one with all of Hoot's modes. */
  private async applyMode(mode: ManagedMode): Promise<boolean> {
    if (this.mode === mode && mode !== 'plan') return true
    if (this.nativeModes !== null) {
      if (!this.nativeModes.includes(mode)) return false
      try {
        await this.agent.request(acp.methods.agent.session.setMode, {
          sessionId: this.id,
          modeId: mode,
        })
      } catch (error) {
        this.showError(error)
        return false
      }
      this.mode = mode
      this.options = this.options.map((option) =>
        option.id === 'mode' && option.type === 'select'
          ? { ...option, currentValue: mode }
          : option,
      )
      this.syncSettings()
      return true
    }
    if (mode === 'plan') {
      if (this.mode === 'plan') return true
      const before = this.mode
      try {
        await this.agent.request(acp.methods.agent.session.setMode, {
          sessionId: this.id,
          modeId: 'plan',
        })
      } catch (error) {
        this.showError(error)
        return false
      }
      this.beforePlan = before
      this.mode = 'plan'
      this.syncSettings()
      return true
    }
    const wasPlan = this.mode === 'plan'
    if (wasPlan) {
      // Leaving plan mode first: the agent's plan mode takes no permission change.
      try {
        await this.agent.request(acp.methods.agent.session.setMode, {
          sessionId: this.id,
          modeId: 'default',
        })
      } catch (error) {
        this.showError(error)
        return false
      }
    }
    try {
      await this.notifyYolo(mode)
    } catch (error) {
      this.showError(error)
      return false
    }
    this.mode = mode
    if (wasPlan) this.beforePlan = null
    this.syncSettings()
    return true
  }

  /** Tells the agent which of its permission modes is on, as it changes it while it runs. */
  private notifyYolo(mode: PlanExitMode): Promise<void> {
    return this.agent.notify('_x.ai/yolo_mode_changed', {
      sessionId: this.id,
      yolo_mode: mode === 'bypassPermissions',
      auto_mode: mode === 'auto',
    })
  }

  /**
   * Leaves plan mode once a plan is approved; in `mode` where the user
   * picked one, telling the agent the permission mode picked.
   */
  private async approvePlan(mode: PlanExitMode | null): Promise<void> {
    if (mode !== null) {
      try {
        if (this.nativeModes !== null) {
          await this.agent.request(acp.methods.agent.session.setMode, {
            sessionId: this.id,
            modeId: mode,
          })
        } else {
          await this.notifyYolo(mode)
        }
      } catch (error) {
        this.showError(error)
      }
    }
    this.mode = mode ?? this.beforePlan ?? 'default'
    this.beforePlan = null
    this.syncSettings()
  }

  /** Leaves plan mode once the user gave up on the plan. */
  private leavePlan(): void {
    if (this.mode !== 'plan') return
    this.mode = this.beforePlan ?? 'default'
    this.beforePlan = null
    this.syncSettings()
  }

  /** Pushes current model, effort and permission mode to `conversation.settings`. */
  private syncSettings(): void {
    const current = currentOf(this.option(CHOICES.model))
    const model =
      current === null
        ? null
        : {
            provider: this.given.reportedAs ?? this.given.provider,
            id: this.modelReported(current),
          }
    this.conversation.settings = {
      model,
      effort: currentOf(this.option(CHOICES.effort)),
      mode: this.mode,
      modes: [...this.currentModes()],
    }
    this.conversation.changed()
  }

  private showWaiting(): void {
    this.conversation.waiting = this.held.map(({ text, pictures }) => withPictures(text, pictures))
    this.conversation.changed()
  }

  /** Sends one user prompt (with any attached images) and waits for the turn to settle. */
  private async prompt(text: string, pictures: readonly string[]): Promise<void> {
    const { conversation } = this
    this.isPrompting = true
    this.deniedTurn = false
    conversation.setBusy(true)
    const shown = withPictures(text, pictures)
    if (shown !== '') conversation.add([{ id: randomUUID(), role: 'user', text: shown }])
    try {
      const blocks = await this.promptBlocks(text, pictures)
      const { stopReason } = await this.agent.request(acp.methods.agent.session.prompt, {
        sessionId: this.id,
        prompt: blocks,
      })
      this.flushLive()
      if (stopReason === 'cancelled') {
        if (this.deniedTurn) {
          conversation.went = 'error'
        } else {
          conversation.went = 'idle'
          if (conversation.rows.at(-1)?.role !== 'stopped') {
            conversation.add([{ id: randomUUID(), role: 'stopped', text: '' }])
          }
        }
      } else {
        conversation.went = 'done'
      }
    } catch (error) {
      this.flushLive()
      const words = error instanceof Error ? error.message : String(error)
      conversation.add(errorRow(randomUUID(), words))
      conversation.went = 'error'
    }
    this.isPrompting = false
    conversation.setBusy(false)
    this.cameToRest()
    const [next] = this.held.splice(0, 1)
    this.showWaiting()
    if (next !== undefined) void this.send(next.text, next.pictures)
  }

  /** Builds ACP content blocks from user text and local picture file paths. */
  private async promptBlocks(
    text: string,
    pictures: readonly string[],
  ): Promise<acp.ContentBlock[]> {
    const blocks: acp.ContentBlock[] = []
    if (text !== '') blocks.push({ type: 'text', text })
    for (const filePath of pictures) {
      const mimeType = issueMediaPathType(filePath)
      if (mimeType === null) continue
      try {
        const bytes = await readFile(filePath)
        blocks.push({ type: 'image', mimeType, data: bytes.toString('base64') })
      } catch {
        // Skip unreadable image paths rather than failing the whole message.
      }
    }
    if (blocks.length === 0) blocks.push({ type: 'text', text: '' })
    return blocks
  }

  /** Where each model's context window is, from Grok Build's model state. */
  private readContexts(modelState: unknown): void {
    if (modelState === undefined || modelState === null) return
    const state = fieldsOf(modelState)
    const listed = Array.isArray(state.availableModels)
      ? listOf(state.availableModels)
      : listOf(state.models)
    for (const model of listed) {
      const id = textOf(model.modelId) || textOf(model.id) || textOf(model.value)
      const meta = metaOf(model)
      const context = positiveNumber(
        meta.contextWindow ??
          model.contextWindow ??
          meta.totalContextTokens ??
          model.totalContextTokens,
      )
      if (id !== '' && context !== null) this.contexts.set(id, context)
    }
    const current = textOf(state.currentModelId) || textOf(state.current_model_id)
    if (current !== '') this.currentModelId = current
  }

  private contextWindowOfCurrent(): number | null {
    const current = currentOf(this.option(CHOICES.model))
    const candidates = [
      current,
      current === null ? null : this.modelReported(current),
      this.currentModelId,
    ].filter((value): value is string => value !== null && value !== '')
    for (const candidate of candidates) {
      const size = this.contexts.get(candidate)
      if (size !== undefined) return size
    }
    return null
  }

  private updateContext(used: number | null, size?: number | null): void {
    const windowSize =
      typeof size === 'number' && Number.isFinite(size) && size > 0
        ? size
        : this.contextWindowOfCurrent()
    if (used === null || used <= 0 || windowSize === null) return
    this.conversation.context = {
      percent: Math.min(100, (used / windowSize) * 100),
      tokens: used,
      window: windowSize,
    }
    this.conversation.changed()
  }

  /** Reads live or per-response token usage from Grok Build's session notifications. */
  private readNotificationContext(params: Record<string, unknown>): void {
    const update = fieldsOf(params.update)
    const live = positiveNumber(metaOf(params).totalTokens ?? metaOf(update).totalTokens)
    if (live !== null) {
      this.updateContext(live)
      return
    }
    const body = typeof update.sessionUpdate === 'string' ? update : params
    const kind = textOf(body.sessionUpdate)
    if (kind === 'response_completed') {
      const usage = fieldsOf(body.usage)
      const total =
        tokenCount(usage.input_tokens) +
        tokenCount(usage.cache_read_input_tokens) +
        tokenCount(usage.cache_creation_input_tokens) +
        tokenCount(usage.output_tokens)
      if (total > 0) this.updateContext(total)
    } else if (kind === 'response_started') {
      const total =
        tokenCount(body.input_tokens) +
        tokenCount(body.cache_read_input_tokens) +
        tokenCount(body.cache_creation_input_tokens)
      if (total > 0) this.updateContext(total)
    }
  }

  /** Handles an incoming ACP `session/update` notification. */
  private updated(update: acp.SessionUpdate): void {
    switch (update.sessionUpdate) {
      case 'available_commands_update':
        this.slashCommands = update.availableCommands.map(({ name, description }) => ({
          name,
          description: description ?? '',
        }))
        return
      case 'config_option_update':
        this.options = update.configOptions
        this.syncSettings()
        return
      case 'current_mode_update': {
        const mode = update.currentModeId
        this.options = this.options.map((option) =>
          option.id === 'mode' && option.type === 'select'
            ? { ...option, currentValue: mode }
            : option,
        )
        if (this.nativeModes !== null) {
          if ((MODES as readonly string[]).includes(mode)) {
            this.mode = mode as ManagedMode
            this.syncSettings()
          }
        } else if (mode === 'plan') {
          // The agent's own modes are plan and default; the permission mode is Hoot's.
          if (this.mode !== 'plan') this.beforePlan = this.mode
          this.mode = 'plan'
          this.syncSettings()
        } else if (this.mode === 'plan' && mode === 'default') {
          this.mode = this.beforePlan ?? 'default'
          this.beforePlan = null
          this.syncSettings()
        }
        return
      }
      case 'session_info_update': {
        const title = textOf(update.title).trim()
        if (title !== '') {
          this.conversation.title = title
          this.conversation.changed()
        }
        return
      }
      case 'usage_update': {
        const { used, size } = update as { used?: unknown; size?: unknown }
        if (typeof used === 'number') {
          this.updateContext(used, typeof size === 'number' ? size : null)
        }
        return
      }
      case 'user_message_chunk': {
        const text = blockText(update.content)
        if (text === '') return
        if (this.loading) this.appendReplay('user', null, text)
        return
      }
      case 'agent_thought_chunk': {
        const text = blockText(update.content)
        if (text === '') return
        const messageId = textOf(fieldsOf(update).messageId) || null
        if (this.loading) {
          this.appendReplay('thought', messageId, text)
        } else {
          this.flushLiveAnswer()
          this.conversation.think(text)
        }
        return
      }
      case 'agent_message_chunk': {
        const text = blockText(update.content)
        if (text === '') return
        const messageId = textOf(fieldsOf(update).messageId) || null
        if (this.loading) {
          this.appendReplay('assistant', messageId, text)
        } else if (!this.isPrompting) {
          this.conversation.add([{ id: `text:${(this.lastId += 1)}`, role: 'assistant', text }])
        } else {
          this.flushLiveThought()
          if (
            this.liveMessageId !== null &&
            messageId !== null &&
            messageId !== this.liveMessageId
          ) {
            this.flushLiveAnswer()
          }
          this.liveMessageId = messageId
          this.conversation.write(text)
        }
        return
      }
      case 'tool_call':
      case 'tool_call_update':
        this.handleToolUpdate(update)
        return
      case 'plan': {
        if (this.loading) this.flushReplay()
        else this.flushLive()
        const steps = update.entries.map((entry) => ({
          title: entry.content,
          status: entry.status,
        }))
        if (steps.length === 0) return
        const id = `plan:${(this.lastId += 1)}`
        this.conversation.add([
          {
            id: `${id}/call`,
            role: 'assistant',
            text: '',
            uses: [{ id, name: 'update_steps', input: { steps } }],
          },
          {
            id: `${id}/result`,
            role: 'user',
            text: '',
            results: [{ id, text: '', isError: false }],
          },
        ])
        return
      }
      default:
        this.hookDenied(update)
        return
    }
  }

  /** Shows a hook that denied the turn as a notice, not as the user stopping it. */
  private hookDenied(payload: unknown): boolean {
    const outer = fieldsOf(payload)
    const candidates = [
      outer,
      fieldsOf(outer.update),
      fieldsOf(outer.event),
      metaOf(outer),
      metaOf(fieldsOf(outer.update)),
      metaOf(fieldsOf(outer.event)),
    ]
    for (const candidate of candidates) {
      const meta = metaOf(candidate)
      const cancellation = meta.cancellationCategory !== undefined ? meta : candidate
      if (cancellation.cancellationCategory !== 'HookDenied') continue
      this.deniedTurn = true
      const context = fieldsOf(cancellation.cancellationContext)
      const reason =
        textOf(context.reason) || textOf(cancellation.reason) || 'The turn was denied by a hook.'
      const last = this.conversation.rows.at(-1)
      if (last?.role !== 'notice' || last.text !== reason) {
        this.conversation.add([{ id: randomUUID(), role: 'notice', text: reason, level: 'error' }])
      }
      return true
    }
    return false
  }

  private handleToolUpdate(update: acp.ToolCall | acp.ToolCallUpdate): void {
    if (this.loading) this.flushReplay()
    else this.flushLive()
    const id = update.toolCallId
    const extra = fieldsOf(update)
    const meta = metaOf(extra)
    const xai = fieldsOf(meta['x.ai/tool'])
    const rawName = textOf(xai.name) || textOf(extra.name)
    const rawTitle = textOf(xai.label) || textOf(update.title)
    const rawKind = textOf(xai.kind) || textOf(update.kind)
    const xaiInput = fieldsOf(xai.input)
    const rawInput =
      Object.keys(xaiInput).length > 0 ? xaiInput : fieldsOf(update.rawInput ?? extra.args)
    const hasInput = Object.keys(rawInput).length > 0

    const entry =
      this.calls.get(id) ??
      (() => {
        const created: TrackedCall = {
          name: '',
          title: '',
          kind: '',
          input: {},
          emittedUse: false,
          emittedResult: false,
        }
        this.calls.set(id, created)
        return created
      })()

    const prevName = entry.name
    const prevInputSize = Object.keys(entry.input).length
    if (rawName !== '') entry.name = grokToolName(rawName, rawKind)
    else if (entry.name === '' && rawKind !== '') entry.name = grokToolName('', rawKind)
    if (rawTitle !== '') entry.title = rawTitle
    if (rawKind !== '') entry.kind = rawKind
    if (hasInput) entry.input = { ...rawInput }

    const tool = entry.name || entry.title || entry.kind || 'tool'
    const shouldEmitUse =
      !entry.emittedUse ||
      (!entry.emittedResult && (entry.name !== prevName || (prevInputSize === 0 && hasInput)))
    if (shouldEmitUse) {
      entry.emittedUse = true
      this.conversation.add([
        {
          id: `${id}/call`,
          role: 'assistant',
          text: '',
          uses: [{ id, name: tool, input: entry.input }],
        },
      ])
    }

    if ((update.status === 'completed' || update.status === 'failed') && !entry.emittedResult) {
      entry.emittedResult = true
      const texts: string[] = []
      const diffs: GrokDiff[] = []
      const images: Picture[] = []
      for (const piece of update.content ?? []) {
        const each = fieldsOf(piece)
        if (each.type === 'diff') {
          diffs.push({
            path: textOf(each.path),
            oldText: textOf(each.oldText) || null,
            newText: textOf(each.newText),
          })
        } else if (each.type === 'content') {
          const content = fieldsOf(each.content)
          if (content.type === 'text') texts.push(textOf(content.text))
          else if (content.type === 'image') {
            images.push({ type: textOf(content.mimeType), data: textOf(content.data) })
          }
        } else if (each.type === 'text') {
          texts.push(textOf(each.text))
        }
      }
      if (images.length > 0) this.pictures.set(id, images)
      const outputText = texts.length > 0 ? texts.join('\n') : rawOutputText(update.rawOutput)
      const edits = grokEditsOf(diffs)
      const rawOutput = fieldsOf(update.rawOutput)
      const resultMeta: Record<string, unknown> = {}
      if (edits.length > 0) resultMeta.edits = edits
      if (typeof rawOutput.exit_code === 'number') resultMeta.exit = rawOutput.exit_code
      const answers = rawUserAnswers(rawOutput)
      if (answers !== null) resultMeta.answers = answers
      if (tool === 'Bash' || tool === 'Shell' || entry.kind === 'execute') {
        resultMeta.shell = process.platform === 'win32' ? 'ps1' : 'sh'
      }
      if (entry.title !== '' && entry.title !== tool) resultMeta.title = entry.title
      const result: ChatViewToolResult = {
        id,
        text: shortened(plain(outputText)),
        isError: update.status === 'failed',
        ...pictured(images.length),
        ...(Object.keys(resultMeta).length > 0 && { result: resultMeta }),
      }
      this.conversation.add([{ id: `${id}/result`, role: 'user', text: '', results: [result] }])
    }
  }

  private appendReplay(role: ReplayBuffer['role'], messageId: string | null, text: string): void {
    if (
      this.replay !== null &&
      this.replay.role === role &&
      (role !== 'assistant' || this.replay.messageId === messageId)
    ) {
      this.replay.text += text
      return
    }
    this.flushReplay()
    this.replay = { role, messageId, text }
  }

  private flushReplay(): void {
    const buffer = this.replay
    this.replay = null
    if (buffer === null || buffer.text.trim() === '') return
    const id = `${buffer.role}:${(this.lastId += 1)}`
    this.conversation.add([{ id, role: buffer.role, text: buffer.text }])
  }

  private flushLiveThought(): void {
    const { thought } = this.conversation
    if (thought === null) return
    if (thought.text.trim() !== '') {
      this.conversation.add([{ id: thought.id, role: 'thought', text: thought.text }])
    }
    this.conversation.thought = null
    this.conversation.changed()
  }

  private flushLiveAnswer(): void {
    const { answer } = this.conversation
    this.liveMessageId = null
    if (answer === null) return
    if (answer.text.trim() !== '') {
      this.conversation.add([{ id: answer.key, role: 'assistant', text: answer.text }])
    }
    this.conversation.answer = null
    this.conversation.changed()
  }

  private flushLive(): void {
    this.flushLiveThought()
    this.flushLiveAnswer()
  }

  /** The values a local choice offers, with what it holds now. */
  private choiceValues(choice: Choice): ConfigValue[] {
    if (choice === 'mode') {
      return this.currentModes().map((mode) => ({
        value: mode,
        name: mode,
        description: '',
        group: null,
      }))
    }
    return valuesOf(this.option(CHOICES[choice]))
  }

  private choiceCurrent(choice: Choice): string | null {
    return choice === 'mode' ? this.mode : currentOf(this.option(CHOICES[choice]))
  }

  private choiceTitle(choice: Choice): string {
    if (choice === 'mode') return this.option('mode')?.name ?? 'Mode'
    return this.given.words[choice]
  }

  /** Enqueues a serialized config option or mode change so concurrent switches never race. */
  private enqueuePick(choice: Choice, value: string): void {
    this.picking = this.picking.then(async () => {
      if (choice === 'effort') {
        const ok = await this.pickIfDifferent(CHOICES.effort, value, true)
        if (ok) this.syncSettings()
        return
      }
      if (choice === 'mode') {
        await this.applyMode(value as ManagedMode)
        return
      }
      const ok = await this.pickIfDifferent(CHOICES.model, value, true)
      if (ok) {
        this.picked(this.id, this.modelReported(value))
        this.syncSettings()
      }
    })
  }

  /** Handles `/model <arg>`, `/effort <arg>`, or `/mode <arg>` when an argument is supplied. */
  private chooseInline(choice: Choice, arg: string): void {
    const values = this.choiceValues(choice)
    const needle = arg.toLowerCase()
    const match = values.find(
      ({ value, name }) => value.toLowerCase() === needle || name.toLowerCase() === needle,
    )
    if (match === undefined) {
      this.choose(choice)
      return
    }
    this.enqueuePick(choice, match.value)
  }

  /** Opens an in-chat picker card for `/model`, `/effort`, or `/mode`. */
  private choose(choice: Choice): void {
    const values = this.choiceValues(choice)
    if (values.length === 0) return
    const labels = values.map((value) =>
      value.group !== null && values.filter((other) => other.name === value.name).length > 1
        ? `${value.name} (${value.group.name})`
        : value.name,
    )
    const options = values.map(({ description }, index) => ({ label: labels[index]!, description }))
    const current = this.choiceCurrent(choice)
    const currentLabel = labels[values.findIndex(({ value }) => value === current)]
    const title = this.choiceTitle(choice)
    const question = {
      id: 'value',
      question: title,
      options,
      ...(currentLabel !== undefined && { current: currentLabel }),
      takesWords: false,
    }
    const input = { questions: [question] }
    this.ask('choice', input, [], true, (answer) => {
      const given = grokAnswer(
        { tool: 'choice', input, suggestions: [] },
        answer,
      ) as GrokAskUserResponse
      if (given.outcome !== 'accepted') return
      const label = given.answers[title]?.[0]
      const value = values[labels.indexOf(String(label))]?.value
      if (value === undefined || label === currentLabel) return
      this.enqueuePick(choice, value)
    })
  }

  private ask(
    tool: string,
    input: Record<string, unknown>,
    suggestions: unknown[],
    isChoiceAsk: boolean,
    take: (answer: ChatViewAnswer) => void,
    feedback?: (words: string) => void,
  ): number {
    const id = (this.lastId += 1)
    this.pending.set(id, {
      isChoice: isChoiceAsk,
      answer: (answer) => {
        this.settle(id)
        take(answer)
      },
      ...(feedback !== undefined && {
        feedback: (words: string) => {
          this.settle(id)
          feedback(words)
        },
      }),
    })
    this.conversation.ask({ id, tool, input, agent: null, suggestions })
    return id
  }

  private settle(id: number): void {
    this.pending.delete(id)
    this.conversation.settle(id)
  }

  /**
   * Handles a request of Grok Build's extensions: its questions, a plan's
   * approval, and MCP elicitations, which it declines. Any other request is
   * answered as one the protocol does not have.
   */
  private async extRequested(
    method: string,
    rawParams: unknown,
    withdrawn: AbortSignal,
  ): Promise<unknown> {
    const { method: name, params } = normalizeGrokExt(method, rawParams)
    switch (name) {
      case 'x.ai/ask_user_question': {
        if (withdrawn.aborted) return { outcome: 'cancelled' }
        const input = {
          questions: Array.isArray(params.questions) ? params.questions : [],
          ...(typeof params.mode === 'string' && { mode: params.mode }),
        }
        return new Promise((resolve) => {
          const id = this.ask('ask_user_question', input, [], false, (answer) => {
            resolve(grokAnswer({ tool: 'ask_user_question', input, suggestions: [] }, answer))
          })
          withdrawn.addEventListener('abort', () => {
            this.settle(id)
            resolve({ outcome: 'cancelled' })
          })
        })
      }
      case 'x.ai/exit_plan_mode': {
        if (withdrawn.aborted) return { outcome: 'abandoned' }
        const input = { plan: textOf(params.planContent) }
        return new Promise((resolve) => {
          const finish = (response: GrokExitPlanResponse) => resolve(response)
          const id = this.ask(
            'exit_plan_mode',
            input,
            [],
            false,
            (answer) => {
              const response = grokAnswer(
                { tool: 'exit_plan_mode', input, suggestions: [] },
                answer,
              ) as GrokExitPlanResponse
              if (response.outcome === 'approved') {
                const pickedMode =
                  answer.allow && 'mode' in answer && isGrokPlanMode(answer.mode)
                    ? answer.mode
                    : null
                void this.approvePlan(pickedMode).then(() => finish(response))
              } else {
                this.leavePlan()
                finish(response)
              }
            },
            (words) => finish(grokPlanFeedback({ tool: 'exit_plan_mode' }, words)),
          )
          withdrawn.addEventListener('abort', () => {
            this.settle(id)
            finish({ outcome: 'abandoned' })
          })
        })
      }
      case 'x.ai/mcp/elicit':
        return { outcome: 'decline' }
      default:
        throw acp.RequestError.methodNotFound(method)
    }
  }

  /** Handles notifications of Grok Build's extensions, session updates and model changes among them. */
  private extNotified(method: string, rawParams: unknown): void {
    const { method: name, params } = normalizeGrokExt(method, rawParams)
    const sessionId = textOf(params.sessionId)
    if (sessionId !== '' && this.id !== '' && sessionId !== this.id) return
    switch (name) {
      case 'x.ai/session_notification':
      case 'x.ai/session/update': {
        this.readNotificationContext(params)
        if (this.hookDenied(params)) return
        const inner = fieldsOf(params.update)
        if (typeof inner.sessionUpdate === 'string') {
          this.updated(inner as unknown as acp.SessionUpdate)
        } else if (typeof params.sessionUpdate === 'string') {
          this.updated(params as unknown as acp.SessionUpdate)
        }
        return
      }
      case 'x.ai/models/update':
        this.readContexts(fieldsOf(params).modelState ?? params)
        return
      default:
        this.hookDenied(params)
        return
    }
  }

  /** Handles an ACP `session/request_permission` call from Grok Build. */
  private permission(
    { toolCall, options }: acp.RequestPermissionRequest,
    withdrawn: AbortSignal,
  ): Promise<acp.RequestPermissionResponse> {
    const bypass = () => {
      const allow =
        options.find(({ kind }) => kind === 'allow_always') ??
        options.find(({ kind }) => kind === 'allow_once')
      return Promise.resolve<acp.RequestPermissionResponse>({
        outcome:
          allow === undefined
            ? { outcome: 'cancelled' }
            : { outcome: 'selected', optionId: allow.optionId },
      })
    }
    if (this.mode === 'bypassPermissions') return bypass()
    const extra = fieldsOf(toolCall)
    const xai = fieldsOf(metaOf(extra)['x.ai/tool'])
    const tracked = this.calls.get(toolCall.toolCallId)
    const name =
      tracked?.name ||
      textOf(xai.name) ||
      textOf(extra.name) ||
      textOf(toolCall.title) ||
      toolCall.toolCallId
    const given =
      tracked !== undefined && Object.keys(tracked.input).length > 0
        ? tracked.input
        : fieldsOf(toolCall.rawInput ?? extra.args)
    const suggestions = options.filter(({ kind }) => kind === 'allow_always')
    const input = { given }
    return new Promise((resolve) => {
      const id = this.ask(name, input, suggestions, false, (answer) => {
        const picked = grokAnswer(
          { tool: name, input, suggestions },
          answer,
        ) as GrokPermissionResponse
        const option =
          picked === 'allow_always'
            ? (options.find(({ kind }) => kind === 'allow_always') ??
              options.find(({ kind }) => kind === 'allow_once'))
            : picked === 'allow_once'
              ? (options.find(({ kind }) => kind === 'allow_once') ??
                options.find(({ kind }) => kind === 'allow_always'))
              : picked === 'reject_always'
                ? (options.find(({ kind }) => kind === 'reject_always') ??
                  options.find(({ kind }) => kind === 'reject_once'))
                : (options.find(({ kind }) => kind === 'reject_once') ??
                  options.find(({ kind }) => kind === 'reject_always'))
        resolve({
          outcome:
            option === undefined
              ? { outcome: 'cancelled' }
              : { outcome: 'selected', optionId: option.optionId },
        })
      })
      withdrawn.addEventListener('abort', () => {
        this.settle(id)
        resolve({ outcome: { outcome: 'cancelled' } })
      })
      if (withdrawn.aborted) {
        this.settle(id)
        resolve({ outcome: { outcome: 'cancelled' } })
      }
    })
  }
}
