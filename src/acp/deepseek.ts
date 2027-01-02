import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import * as acp from '@agentclientprotocol/sdk'
import type { AcpSession } from '../shared/acp-session'
import type {
  ChatViewAnswer,
  ChatViewAsk,
  ChatViewCommand,
  ChatViewSendHow,
  ChatViewSteerResult,
} from '../shared/chat-view'
import { listOf, textOf } from '../shared/conversation-parts'
import {
  deepSeekAnswer,
  deepSeekAskCard,
  deepSeekPlanFeedback,
  deepSeekRows,
  errorRow,
  type DeepSeekEvent,
} from '../shared/deepseek-conversation'
import { startAgent, type Agent, type AgentEnd, type AgentListener } from './agent'
import type { Conversation } from './conversation'
import type { Picture, Session } from './session'
import { updateRows } from './updates'

/** How long the harness may take to load Hoot's plugin once it answers. */
const PLUGIN_MS = 3_000
/** How long a turn may take to end once it is stopped. */
const STOP_MS = 2_000
/** How long Hoot's plugin may take to answer. */
const REPLY_MS = 2_000

/** The provider of a model the harness lists nowhere: DeepSeek, as the harness's own app starts with. */
const DEFAULT_PROVIDER = 'deepseek-official'

/** A piece of what the model writes. */
type Piece =
  | { type: 'reasoning-delta' | 'text-delta'; text: string }
  | { type: 'tool-call-delta'; id: string; name?: string; argumentsDelta: string }

/** What Hoot's plugin in the harness tells (see resources/deepseek-plugin/hoot.ts), most of it of a conversation. */
type Told = { session?: string | null } & ToldThing

type ToldThing =
  | { told: 'ready' }
  | { told: 'before'; events: DeepSeekEvent[] }
  | { told: 'event'; event: DeepSeekEvent }
  | { told: 'status'; status: 'idle' | 'running' }
  | { told: 'written'; piece: Piece | null }
  | { told: 'waiting'; texts: string[] }
  | { told: 'discarded'; text: string }
  | {
      told: 'modes'
      preset: string | null
      presets: string[]
      hasPlan: boolean
      plan: boolean
    }
  | {
      told: 'asked'
      id: number
      kind: 'approval'
      tool: string
      given: string | null
      reason: string
    }
  | { told: 'asked'; id: number; kind: 'questions'; questions: unknown[] }
  | { told: 'withdrawn'; id: number }
  /** What the plugin was asked for, by the number it was asked with. */
  | { told: 'reply'; id: number; value: unknown }

/** Something that waits for the user's answer. */
interface Pending {
  /** The number the plugin has it by; `null` for what the plugin does not ask. */
  asked: number | null
  /** Takes the answer; `null` where the user gives none. */
  answer(given: unknown): void
}

/** What the harness leaves to the user in the middle of a conversation, by the commands that offer it. */
const CHOICES = { model: 'model', effort: 'reasoning_effort' } as const

type Choice = keyof typeof CHOICES

function isChoice(name: string): name is Choice {
  return Object.hasOwn(CHOICES, name)
}

/** A value a choice has, with the group it comes in, where it comes in one. */
interface Value {
  value: string
  name: string
  description: string
  group: acp.SessionConfigSelectGroup | null
}

/** The values a choice has. */
function valuesOf(option: acp.SessionConfigOption | undefined): Value[] {
  if (option?.type !== 'select') return []
  const valueIn =
    (group: Value['group']) =>
    ({ value, name, description }: acp.SessionConfigSelectOption): Value => ({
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

/** A model as the harness has it: by the provider it runs it at too. */
interface Model {
  provider: string
  id: string
}

/** The value of the harness's choice of models that stands for one: `["deepseek-official","deepseek-flash"]`. */
function modelValue({ provider, id }: Model): string {
  return JSON.stringify([provider, id])
}

/** The model a value of that choice stands for. */
function modelOf(value: string): Model {
  const [provider, id] = JSON.parse(value) as [string, string]
  return { provider, id }
}

/** Maps DeepSeek permission preset names to Hoot's mode names, and back. */
const PRESET_TO_MODE: Readonly<Record<string, string>> = {
  'read-only': 'default',
  'workspace-write': 'acceptEdits',
  auto: 'auto',
  'danger-full-access': 'bypassPermissions',
}
const MODE_TO_PRESET: Readonly<Record<string, string>> = {
  default: 'read-only',
  acceptEdits: 'workspace-write',
  auto: 'auto',
  bypassPermissions: 'danger-full-access',
}

/** A session with DeepSeek Harness, by its server for the Agent Client Protocol and Hoot's plugin in it. */
export class DeepSeekSession implements Session {
  /** Settles once the harness has ended. */
  readonly ended: Promise<AgentEnd>
  private readonly agent: Agent
  /** The conversation, by the harness's id of it. */
  private id = ''
  /** Whether Hoot's plugin runs in the harness, which then tells of the conversation in place of the protocol. */
  private hasPlugin = false
  private pluginLoaded = () => {}
  private options: readonly acp.SessionConfigOption[] = []
  private preset: string | null = null
  private presets: string[] = []
  private hasPlan = false
  private planActive = false
  /** Settles once what the next message goes by is there: what the user picked last, or the conversation before what they took back. */
  private settled: Promise<unknown> = Promise.resolve()
  /** Whether a prompt is in the harness's hands, and whether its agent runs, which it also does by itself. */
  private isPrompting = false
  private isRunning = false
  /** Whether the last prompt was stopped. */
  private isStopped = false
  private cameToRest = () => {}
  /** The messages the harness was not given yet, and those its agent has yet to read. */
  private readonly held: string[] = []
  private unread: string[] = []
  /** What the harness puts away unread as the turn is stopped. */
  private discarded: string[] | null = null
  private readonly pending = new Map<number, Pending>()
  private readonly replies = new Map<number, (value: unknown) => void>()
  private lastId = 0

  /** `sent` is told the conversation each message goes to, or is to go to, and `picked` the model picked in it. */
  constructor(
    private readonly given: AcpSession,
    private readonly conversation: Conversation,
    private readonly sent: (conversation: string) => void,
    private readonly picked: (conversation: string, model: Model) => void,
  ) {
    const listener: AgentListener = {
      updated: (update) => {
        if (update.sessionUpdate === 'usage_update') {
          const { used, size } = update as { used?: unknown; size?: unknown }
          if (typeof used === 'number' && typeof size === 'number' && size > 0) {
            conversation.context = {
              percent: Math.min(100, (used / size) * 100),
              tokens: used,
              window: size,
            }
            conversation.changed()
          }
          return
        }
        if (!this.hasPlugin) conversation.add(updateRows(update, () => (this.lastId += 1)))
      },
      asked: (request, withdrawn) => this.permission(request, withdrawn),
      told: (message) => this.told(message as Told),
    }
    this.agent = startAgent(given.file, given.args, listener)
    this.ended = this.agent.ended
    if (given.message !== null) void this.send(given.message)
  }

  /** Has the harness begin the conversation, or go on with it; rejects where it cannot. */
  async open(): Promise<void> {
    const { agent, given, conversation } = this
    const loaded = new Promise<void>((resolve) => {
      this.pluginLoaded = resolve
      if (this.hasPlugin) resolve()
    })
    await agent.request(acp.methods.agent.initialize, {
      protocolVersion: acp.PROTOCOL_VERSION,
      clientCapabilities: {},
    })
    await Promise.race([loaded, sleep(PLUGIN_MS)])
    await this.enter(given.conversation)
    const isPicked = given.model === null ? true : await this.pickModel(given.provider, given.model)
    // How much it is to think is a level of that model's.
    if (isPicked && given.effort !== null) await this.pick(CHOICES.effort, given.effort)
    this.syncSettings()
    conversation.isOpen = true
    const held = this.held.splice(0)
    this.showWaiting()
    for (const text of held) await this.send(text)
  }

  async send(text: string, _pictures?: readonly string[], how?: ChatViewSendHow): Promise<boolean> {
    if (!this.conversation.isOpen) {
      this.held.push(text)
      this.showWaiting()
      return true
    }
    const name = /^\/([\w-]+)(?!\S)/.exec(text)?.[1]
    const [ask] = this.conversation.asks
    // What is said while it asks something is in place of an answer to that.
    if (ask !== undefined && name === undefined) {
      const { kind } = deepSeekAskCard(ask)
      if (kind === 'plan') {
        this.changePlan(ask, text)
        return true
      }
      // Putting its questions away ends the turn, after which it goes on with what is held.
      const ends = kind === 'questions' && this.pending.get(ask.id)?.asked !== null
      if (ends) this.held.push(text)
      this.answer(ask, { allow: false })
      if (ends) return true
    }
    await this.settled
    this.sent(this.id)
    const busy = this.isPrompting || this.isRunning
    if (how === 'queue' && busy) {
      this.held.push(text)
      this.showWaiting()
      return true
    }
    if (name !== undefined && isChoice(name)) {
      this.choose(name)
      return true
    }
    if (name !== undefined && (await this.harnessCommands()).some((known) => known.name === name)) {
      this.agent.tell({ do: 'run', session: this.id, line: text })
      return true
    }
    if (!busy) void this.prompt(text)
    else if (this.hasPlugin) {
      this.agent.tell({ do: 'steer', session: this.id, message: randomUUID(), text })
    } else {
      this.held.push(text)
      this.showWaiting()
    }
    return true
  }

  async steer(text: string): Promise<ChatViewSteerResult> {
    const at = this.held.lastIndexOf(text)
    if (at !== -1) this.held.splice(at, 1)
    else if (!(await this.retract(text))) return 'refused'
    this.showWaiting()
    if (!this.isPrompting && !this.isRunning) {
      return (await this.send(text)) ? 'sent' : 'refused'
    }
    if (this.hasPlugin) {
      this.agent.tell({ do: 'steer', session: this.id, message: randomUUID(), text })
      return 'sent'
    }
    return this.fallbackSteer(text)
  }

  /** Stops the turn without giving the rest of the queue back, then sends this message. */
  private async fallbackSteer(text: string): Promise<ChatViewSteerResult> {
    const rest = this.held.splice(0)
    this.showWaiting()
    const stop = this.cameToRest
    const restWait = new Promise<void>((resolve) => {
      this.cameToRest = resolve
    })
    await this.agent.notify(acp.methods.agent.session.cancel, { sessionId: this.id })
    if (this.conversation.turn !== null) await Promise.race([restWait, sleep(STOP_MS)])
    this.cameToRest = stop
    this.held.push(...rest)
    this.showWaiting()
    return (await this.send(text)) ? 'sent' : 'refused'
  }

  async retract(text: string): Promise<boolean> {
    const at = this.held.lastIndexOf(text)
    if (at === -1) return (await this.fromPlugin({ do: 'retract', text })) === true
    this.held.splice(at, 1)
    this.showWaiting()
    return true
  }

  async stop(): Promise<string[]> {
    const unread = this.held.splice(0)
    this.discarded = unread
    this.showWaiting()
    const rest = new Promise<void>((resolve) => {
      this.cameToRest = resolve
    })
    await this.agent.notify(acp.methods.agent.session.cancel, { sessionId: this.id })
    if (this.conversation.turn !== null) await Promise.race([rest, sleep(STOP_MS)])
    this.discarded = null
    return unread
  }

  answer(ask: ChatViewAsk, answer: ChatViewAnswer): void {
    const pending = this.pending.get(ask.id)
    if (pending === undefined) return
    const given = deepSeekAnswer(ask, answer)
    if (given !== null || pending.asked === null) pending.answer(given)
    else {
      // What they wrote before goes on in place of what they said no to.
      void this.stop().then((unread) => {
        if (unread.length > 0) void this.send(unread.join('\n\n'))
      })
    }
  }

  changePlan(ask: ChatViewAsk, words: string): void {
    this.pending.get(ask.id)?.answer(deepSeekPlanFeedback(ask, words))
  }

  async commands(): Promise<ChatViewCommand[]> {
    const own = Object.keys(CHOICES)
      .filter(isChoice)
      .filter((name) => valuesOf(this.option(CHOICES[name])).length > 0)
      .map((name) => ({ name, description: this.given.words[name] }))
    return [...own, ...(await this.harnessCommands())]
  }

  async picture(call: string, index: number): Promise<Picture | null> {
    return (await this.fromPlugin({ do: 'picture', call, index })) as Picture | null
  }

  rewind(before: string): Promise<boolean> {
    if (this.conversation.turn !== null) return Promise.resolve(false)
    const goes = this.settled.then(() => this.goBack(before))
    this.settled = goes.catch(() => {})
    return goes
  }

  async setModel(provider: string | null, model: string): Promise<boolean> {
    await this.settled
    const ok = await this.pickModel(provider, model)
    if (ok) {
      const current = currentOf(this.option(CHOICES.model))
      if (current !== null) this.picked(this.id, modelOf(current))
      this.syncSettings()
    }
    return ok
  }

  async setEffort(effort: string): Promise<boolean> {
    await this.settled
    const ok = await this.pick(CHOICES.effort, effort)
    if (ok) this.syncSettings()
    return ok
  }

  async setMode(mode: string): Promise<boolean> {
    await this.settled
    if (mode === 'plan') {
      if (this.planActive) return true
      const ok = (await this.fromPlugin({ do: 'mode', plan: true })) === true
      if (ok) {
        this.planActive = true
        this.syncSettings()
      }
      return ok
    }
    const preset = MODE_TO_PRESET[mode]
    if (preset === undefined) return false
    const ok =
      (await this.fromPlugin({
        do: 'mode',
        preset,
        ...(this.planActive && { plan: false }),
      })) === true
    if (ok) {
      this.planActive = false
      this.preset = preset
      this.syncSettings()
    }
    return ok
  }

  async compact(): Promise<boolean> {
    return (await this.fromPlugin({ do: 'compact' })) === true
  }

  quit(): void {
    this.agent.close()
  }

  /** Has the harness begin a conversation, or go on with the one of an id; rejects where it cannot. */
  private async enter(conversation: string | null): Promise<void> {
    const { session } = acp.methods.agent
    const place: acp.NewSessionRequest = { cwd: process.cwd(), mcpServers: [] }
    const entered =
      conversation === null
        ? await this.agent.request(session.new, place)
        : {
            sessionId: conversation,
            ...(await this.agent.request(session.resume, { sessionId: conversation, ...place })),
          }
    this.id = entered.sessionId
    this.options = entered.configOptions ?? []
    this.syncSettings()
  }

  /** Pushes current model, effort and permission modes to `conversation.settings`. */
  private syncSettings(): void {
    const currentModel = currentOf(this.option(CHOICES.model))
    let model: { provider: string | null; id: string } | null = null
    if (currentModel !== null) {
      const parsed = modelOf(currentModel)
      const reported =
        parsed.provider === this.given.provider
          ? (this.given.reportedAs ?? parsed.provider)
          : parsed.provider
      model = { provider: reported, id: parsed.id }
    }
    const effort = currentOf(this.option(CHOICES.effort))
    const mapped = this.presets
      .map((name) => PRESET_TO_MODE[name])
      .filter((name): name is string => name !== undefined)
    const modes = this.hasPlan ? [...mapped, 'plan'] : mapped
    const mode = this.planActive
      ? 'plan'
      : this.preset !== null
        ? (PRESET_TO_MODE[this.preset] ?? null)
        : null
    this.conversation.settings = { model, effort, mode, modes }
    this.conversation.changed()
  }

  /**
   * Goes on in another conversation, which is this one before a message: what
   * happened in one the harness never takes away. Before the first of all that
   * is a new one, as the harness gives no other a name of its own.
   */
  private async goBack(before: string): Promise<boolean> {
    const { agent, conversation, id: left, options } = this
    if (conversation.rows[0]?.id === before) await this.enter(null)
    else {
      const id = await this.fromPlugin({ do: 'fork', before })
      if (typeof id !== 'string') return false
      await this.enter(id)
    }
    conversation.goBack(before)
    // Nothing of the other's runs on in this one.
    this.isRunning = false
    this.unread = []
    this.setBusy()
    this.showWaiting()
    void agent.request(acp.methods.agent.session.close, { sessionId: left }).catch(() => {})
    // How it runs is as it was, not as it was back then.
    for (const choice of Object.values(CHOICES)) {
      const value = currentOf(options.find((option) => option.id === choice))
      if (value !== null && value !== currentOf(this.option(choice))) await this.pick(choice, value)
    }
    this.sent(this.id)
    return true
  }

  private option(id: string): acp.SessionConfigOption | undefined {
    return this.options.find((option) => option.id === id)
  }

  private async harnessCommands(): Promise<ChatViewCommand[]> {
    return ((await this.fromPlugin({ do: 'commands' })) ?? []) as ChatViewCommand[]
  }

  /** Asks the plugin for something; `null` where it does not have it, or does not answer. */
  private async fromPlugin(request: object): Promise<unknown> {
    if (!this.hasPlugin) return null
    const id = (this.lastId += 1)
    const reply = new Promise<unknown>((resolve) => this.replies.set(id, resolve))
    this.agent.tell({ ...request, id, session: this.id })
    const value = await Promise.race([reply, sleep(REPLY_MS, null)])
    this.replies.delete(id)
    return value
  }

  /** Gives the harness a message, which it is at until its agent and all it had others do are at rest. */
  private async prompt(text: string): Promise<void> {
    const { conversation } = this
    this.isPrompting = true
    if (!this.hasPlugin) {
      conversation.add([{ id: randomUUID(), role: 'user', text, at: Date.now() }])
    }
    this.setBusy()
    try {
      const { stopReason } = await this.agent.request(acp.methods.agent.session.prompt, {
        sessionId: this.id,
        prompt: [{ type: 'text', text }],
      })
      this.isStopped = stopReason === 'cancelled'
      if (!this.hasPlugin) conversation.went = 'done'
    } catch (error) {
      const words = error instanceof Error ? error.message : String(error)
      // The plugin tells how a turn went.
      if (!this.hasPlugin || !words.includes('turn failed: ')) {
        conversation.add(errorRow(randomUUID(), words))
        conversation.went = 'error'
      }
    }
    this.isPrompting = false
    this.setBusy()
    const [next] = this.held.splice(0, 1)
    if (next !== undefined) void this.send(next)
    this.showWaiting()
  }

  private setBusy(): void {
    const { conversation } = this
    const isBusy = this.isPrompting || this.isRunning
    if (!isBusy && this.isStopped) {
      this.isStopped = false
      conversation.went = 'idle'
      // What only others were at for the agent was no turn of its own, whose end the plugin tells.
      if (conversation.rows.at(-1)?.role !== 'stopped') {
        conversation.add([{ id: randomUUID(), role: 'stopped', text: '' }])
      }
    }
    conversation.setBusy(isBusy)
    if (!isBusy) this.cameToRest()
  }

  private showWaiting(): void {
    this.conversation.waiting = [...this.unread, ...this.held]
    this.conversation.changed()
  }

  /** Has the harness take a value of a choice, and says so where it does not. */
  private async pick(configId: string, value: string): Promise<boolean> {
    try {
      const { configOptions } = await this.agent.request(
        acp.methods.agent.session.setConfigOption,
        { sessionId: this.id, configId, value },
      )
      this.options = configOptions
      this.syncSettings()
      return true
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error)
      this.conversation.add(errorRow(randomUUID(), text))
      return false
    }
  }

  /**
   * Has the conversation run a model, of a provider, or of one the harness
   * has credentials for, the one the conversation is on before another: of a
   * provider it has none for, it lists no more than the model that is set.
   * Tells whether it runs it.
   */
  private async pickModel(provider: string | null, id: string): Promise<boolean> {
    const option = this.option(CHOICES.model)
    const current = currentOf(option)
    const on = current === null ? null : modelOf(current).provider
    const values = valuesOf(option)
    const listed = values.flatMap(({ value, group }) => {
      const model = modelOf(value)
      return model.id === id ? [{ ...model, isOpen: (group?.options.length ?? 0) > 1 }] : []
    })
    const open = listed.filter(({ isOpen }) => isOpen)
    const at = open.find((model) => model.provider === on) ?? open[0] ?? listed[0]
    const value = modelValue({ provider: provider ?? at?.provider ?? DEFAULT_PROVIDER, id })
    if (value === current) return true
    // With credentials for none, the harness says so once it is to answer.
    if (values.every((each) => each.value === current)) return false
    // It says so where it does not have the model.
    return this.pick(CHOICES.model, value)
  }

  /** Asks the user for a value of a choice, as the agent asks something. */
  private choose(choice: Choice): void {
    const id = CHOICES[choice]
    const option = this.option(id)
    const values = valuesOf(option)
    // Two providers may have a model of one name.
    const labels = values.map((value) =>
      value.group !== null && values.filter((other) => other.name === value.name).length > 1
        ? `${value.name} (${value.group.name})`
        : value.name,
    )
    const options = values.map(({ description }, index) => ({ label: labels[index]!, description }))
    const current = labels[values.findIndex(({ value }) => value === currentOf(option))]
    const questions = [{ id, question: this.given.words[choice], options, current }]
    this.ask('choice', { questions }, null, (given) => {
      const [answer] = listOf((given as { answers?: unknown } | null)?.answers)
      const label = Array.isArray(answer?.selected) ? answer.selected[0] : undefined
      const value = values[labels.indexOf(String(label))]?.value
      if (value === undefined || label === current) return
      this.settled = this.pick(id, value).then((isPicked) => {
        if (isPicked && choice === 'model') this.picked(this.id, modelOf(value))
      })
    })
  }

  private ask(
    tool: string,
    input: Record<string, unknown>,
    asked: number | null,
    take: (given: unknown) => void,
  ): number {
    const id = (this.lastId += 1)
    this.pending.set(id, {
      asked,
      answer: (given) => {
        this.settle(id)
        take(given)
      },
    })
    this.conversation.ask({ id, tool, input, agent: null, suggestions: [] })
    return id
  }

  /** What was asked waits for no answer any more. */
  private settle(id: number): void {
    this.pending.delete(id)
    this.conversation.settle(id)
  }

  /** What the protocol asks to be allowed, where the plugin does not. */
  private permission(
    { toolCall, options }: acp.RequestPermissionRequest,
    withdrawn: AbortSignal,
  ): Promise<acp.RequestPermissionResponse> {
    const use = this.conversation.rows
      .flatMap(({ uses = [] }) => uses)
      .findLast(({ id }) => id === toolCall.toolCallId)
    return new Promise((resolve) => {
      const id = this.ask(
        use?.name ?? toolCall.title ?? toolCall.toolCallId,
        { given: use?.input ?? toolCall.rawInput ?? {} },
        null,
        (given) => {
          const kind = given === 'allowed-once' ? 'allow_once' : 'reject_once'
          const option = options.find((each) => each.kind === kind)
          resolve({
            outcome:
              option === undefined
                ? { outcome: 'cancelled' }
                : { outcome: 'selected', optionId: option.optionId },
          })
        },
      )
      withdrawn.addEventListener('abort', () => {
        this.settle(id)
        resolve({ outcome: { outcome: 'cancelled' } })
      })
    })
  }

  private told(message: Told): void {
    const { session = null } = message
    // One it went back from, or is to go on in, has no say.
    if (session !== null && this.id !== '' && session !== this.id) return
    switch (message.told) {
      case 'ready':
        this.hasPlugin = true
        this.pluginLoaded()
        break
      case 'before':
        for (const event of message.events) this.happened(event)
        break
      case 'event':
        this.happened(message.event)
        break
      case 'status':
        this.isRunning = message.status === 'running'
        this.setBusy()
        break
      case 'written':
        this.written(message.piece)
        break
      case 'waiting':
        this.unread = message.texts
        this.showWaiting()
        break
      case 'discarded':
        this.discarded?.push(message.text)
        break
      case 'modes':
        this.preset = message.preset
        this.presets = message.presets
        this.hasPlan = message.hasPlan
        if (message.plan) this.planActive = true
        this.syncSettings()
        break
      case 'asked': {
        const { id: asked } = message
        const take = (answer: unknown) => this.agent.tell({ do: 'answer', id: asked, answer })
        if (message.kind === 'questions') {
          const { questions } = message
          this.ask('questions', { questions }, asked, take)
        } else {
          const { tool, given, reason } = message
          this.ask(tool, { given: givenIn(given), reason }, asked, take)
        }
        break
      }
      case 'withdrawn':
        for (const [id, { asked }] of this.pending) if (asked === message.id) this.settle(id)
        break
      case 'reply':
        this.replies.get(message.id)?.(message.value)
        break
    }
  }

  /** Takes in what the model writes on; `null` as it begins, or where what it wrote came to nothing. */
  private written(piece: Piece | null): void {
    const { conversation } = this
    switch (piece?.type) {
      case undefined:
        return conversation.writeAnew()
      case 'reasoning-delta':
        return conversation.think(piece.text)
      case 'text-delta':
        return conversation.write(piece.text)
      case 'tool-call-delta':
        return conversation.call(piece.id, piece.name, piece.argumentsDelta)
    }
  }

  /** Takes in something that happened in the conversation. */
  private happened(event: DeepSeekEvent): void {
    const { conversation } = this
    const data = event.data as Record<string, unknown>
    if (event.type === 'session/title') conversation.title = textOf(data.title)
    if (event.type === 'turn/end') {
      const { kind } = data.reason as { kind: string }
      conversation.went = kind === 'error' ? 'error' : kind === 'aborted' ? 'idle' : 'done'
    }
    if (event.type === 'compaction/start') conversation.isCompacting = true
    if (event.type === 'compaction/end') conversation.isCompacting = false
    if (event.type === 'plan/mode') {
      this.planActive = data.active === true
      this.syncSettings()
    }
    conversation.add(deepSeekRows(event))
    // Its calls come one by one, as they run.
    if (event.type === 'assistant/message') conversation.hasWritten()
    conversation.changed()
  }
}

/** What a call was given, as the model wrote it. */
function givenIn(written: string | null): unknown {
  try {
    return JSON.parse(written ?? '{}')
  } catch {
    return {}
  }
}
