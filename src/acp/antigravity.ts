import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import * as acp from '@agentclientprotocol/sdk'
import type { AcpSession } from '../shared/acp-session'
import {
  antigravityAnswer,
  antigravityAskForm,
  antigravityEditsOf,
  antigravityFormContent,
  type AntigravityDiff,
  type AntigravityFormAnswer,
} from '../shared/antigravity-conversation'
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
import { issueMediaPathType } from '../shared/issue-media'
import { startAgent, type Agent, type AgentEnd, type AgentListener } from './agent'
import type { Conversation } from './conversation'
import type { Picture, Session } from './session'

/** How long a turn may take to end once it is cancelled. */
const STOP_MS = 2_000

/** Slash commands that change an ACP session config option directly. */
const CHOICES = { model: 'model', effort: 'thought_level', mode: 'mode' } as const

type Choice = keyof typeof CHOICES

function isChoice(name: string): name is Choice {
  return Object.hasOwn(CHOICES, name)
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

/** Something waiting for the user's answer (either an ACP permission request or a local choice). */
interface Pending {
  isChoice: boolean
  answer(given: unknown): void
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

/**
 * A session with Antigravity CLI over its Agent Client Protocol stdio server
 * (`agy acp`): streams thoughts, messages, tool calls, diffs, images, slash
 * commands, and permission requests into Hoot's conversation and chat view.
 */
export class AntigravitySession implements Session {
  /** Settles once `agy acp` has exited. */
  readonly ended: Promise<AgentEnd>
  private readonly agent: Agent
  private id = ''
  private options: readonly acp.SessionConfigOption[] = []
  private slashCommands: readonly ChatViewCommand[] = []
  /** Serializes config option updates so concurrent changes do not race. */
  private picking: Promise<void> = Promise.resolve()
  /** True while `session/load` is replaying historical `session/update` notifications. */
  private loading = false
  private replay: ReplayBuffer | null = null
  /** Tracks the `messageId` of the currently streaming assistant answer chunk. */
  private liveMessageId: string | null = null
  private isPrompting = false
  /** How many `session/prompt` requests are open; a steer adds one. */
  private prompts = 0
  /** The prompt that carries the turn that is running; `null` while none is. */
  private turnPrompt: Promise<unknown> | null = null
  private cameToRest = () => {}
  private readonly held: QueuedMessage[] = []
  private readonly calls = new Map<string, TrackedCall>()
  private readonly pictures = new Map<string, Picture[]>()
  private readonly pending = new Map<number, Pending>()
  /** The questions `agy acp` asks over an elicitation, by the call they belong to, to cancel once that call ends. */
  private readonly elicitations = new Map<string, () => void>()
  private lastId = 0

  /**
   * `sent` reports the conversation id each message goes to, and `picked`
   * reports a model chosen mid-session via `/model`.
   */
  constructor(
    private readonly given: AcpSession,
    private readonly conversation: Conversation,
    private readonly sent: (conversation: string) => void,
    private readonly picked: (conversation: string, model: string) => void,
  ) {
    const listener: AgentListener = {
      updated: (update) => this.updated(update),
      asked: (request, withdrawn) => this.permission(request, withdrawn),
      elicited: (request, withdrawn) => this.elicited(request, withdrawn),
      told: () => {},
    }
    this.agent = startAgent(given.file, given.args, listener, { ipc: false })
    this.ended = this.agent.ended
    if (given.message !== null) void this.send(given.message)
  }

  /** Connects to `agy acp`, creates or loads the conversation, and applies model/effort. */
  async open(): Promise<void> {
    const { agent, given, conversation } = this
    await agent.request(acp.methods.agent.initialize, {
      protocolVersion: acp.PROTOCOL_VERSION,
      // Told agy takes forms, its `ask_question` asks as an elicitation tied to the call (1.5.15+).
      clientCapabilities: { elicitation: { form: {} } },
    })
    const place: acp.NewSessionRequest = { cwd: process.cwd(), mcpServers: [] }
    if (given.conversation === null) {
      const begun = await agent.request(acp.methods.agent.session.new, place)
      this.id = begun.sessionId
      this.options = begun.configOptions ?? []
    } else {
      this.id = given.conversation
      this.loading = true
      try {
        const loaded = await agent.request(acp.methods.agent.session.load, {
          sessionId: this.id,
          ...place,
        })
        this.flushReplay()
        this.options = loaded.configOptions ?? []
      } finally {
        this.loading = false
        this.replay = null
      }
    }
    // Apply model first, then thinking level serially so option lists match the chosen model.
    const modelPicked =
      given.model === null ? true : await this.pickIfDifferent(CHOICES.model, given.model, true)
    if (modelPicked && given.effort !== null) {
      const offered = valuesOf(this.option(CHOICES.effort))
      if (offered.some(({ value }) => value === given.effort)) {
        await this.pickIfDifferent(CHOICES.effort, given.effort, false)
      }
    }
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
    // Typing text while an approval or picker waits settles that ask first.
    if (ask !== undefined && (commandName === undefined || !isChoice(commandName))) {
      const isChoiceAsk = this.pending.get(ask.id)?.isChoice === true
      this.answer(ask, { allow: false })
      if (!isChoiceAsk && this.isPrompting) {
        this.held.push({ text, pictures })
        this.showWaiting()
        return true
      }
    }
    await this.picking
    if (commandName !== undefined && isChoice(commandName) && pictures.length === 0) {
      if (commandArg === undefined) this.choose(commandName)
      else this.chooseInline(commandName, commandArg)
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
    if (name !== undefined && !isChoice(name)) {
      this.held.push(held)
      this.showWaiting()
      return 'queued'
    }
    let blocks: acp.ContentBlock[]
    try {
      blocks = await this.promptBlocks(held.text, held.pictures)
    } catch {
      this.held.push(held)
      this.showWaiting()
      return 'queued'
    }
    // `agy acp` takes a second `session/prompt` as a steer: the prompt that
    // carries the turn answers, and a refusal comes back on the new one.
    const running = this.turnPrompt
    this.prompts += 1
    const steered = this.agent.request(acp.methods.agent.session.prompt, {
      sessionId: this.id,
      prompt: blocks,
    })
    this.turnPrompt = steered
    const taken = await Promise.race([
      steered.then(
        () => true,
        () => false,
      ),
      (running ?? steered).then(
        () => true,
        () => true,
      ),
    ])
    if (!taken) {
      this.prompts = Math.max(0, this.prompts - 1)
      this.turnPrompt = running
      this.held.push(held)
      this.showWaiting()
      return 'queued'
    }
    const shown = withPictures(held.text, held.pictures)
    if (shown !== '') this.conversation.add([{ id: randomUUID(), role: 'user', text: shown }])
    void steered.then(
      () => this.promptEnded(),
      () => this.promptEnded(),
    )
    return 'sent'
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
    const pending = this.pending.get(ask.id)
    if (pending === undefined) return
    pending.answer(antigravityAnswer(ask, answer))
  }

  changePlan(ask: ChatViewAsk, _words: string): void {
    this.answer(ask, { allow: false })
  }

  async commands(): Promise<ChatViewCommand[]> {
    const own: ChatViewCommand[] = []
    for (const name of Object.keys(CHOICES).filter(isChoice)) {
      const option = this.option(CHOICES[name])
      if (valuesOf(option).length === 0) continue
      const description = name === 'mode' ? (option?.name ?? 'Mode') : this.given.words[name]
      own.push({ name, description })
    }
    const seen = new Set(own.map(({ name }) => name))
    return [...own, ...this.slashCommands.filter(({ name }) => !seen.has(name))]
  }

  async picture(call: string, index: number): Promise<Picture | null> {
    return this.pictures.get(call)?.[index] ?? null
  }

  quit(): void {
    this.agent.close()
  }

  private option(id: string): acp.SessionConfigOption | undefined {
    return this.options.find((option) => option.id === id)
  }

  private showWaiting(): void {
    this.conversation.waiting = this.held.map(({ text, pictures }) => withPictures(text, pictures))
    this.conversation.changed()
  }

  /** Sends one user prompt (with any attached images) and waits for the turn to settle. */
  private async prompt(text: string, pictures: readonly string[]): Promise<void> {
    const { conversation } = this
    this.isPrompting = true
    this.prompts += 1
    conversation.setBusy(true)
    const shown = withPictures(text, pictures)
    if (shown !== '') conversation.add([{ id: randomUUID(), role: 'user', text: shown }])
    try {
      const blocks = await this.promptBlocks(text, pictures)
      const pending = this.agent.request(acp.methods.agent.session.prompt, {
        sessionId: this.id,
        prompt: blocks,
      })
      this.turnPrompt = pending
      const { stopReason } = await pending
      this.flushLive()
      if (this.prompts > 1) {
        this.prompts -= 1
        return
      }
      if (stopReason === 'cancelled') {
        conversation.went = 'idle'
        if (conversation.rows.at(-1)?.role !== 'stopped') {
          conversation.add([{ id: randomUUID(), role: 'stopped', text: '' }])
        }
      } else {
        conversation.went = 'done'
      }
    } catch (error) {
      this.flushLive()
      if (this.prompts > 1) {
        this.prompts -= 1
        return
      }
      const words = error instanceof Error ? error.message : String(error)
      conversation.add(errorRow(randomUUID(), words))
      conversation.went = 'error'
    }
    this.turnPrompt = null
    this.promptEnded()
  }

  /** Ends the turn once no prompt is open, then sends the next held message. */
  private promptEnded(): void {
    this.prompts = Math.max(0, this.prompts - 1)
    if (this.prompts > 0) return
    const { conversation } = this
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
        return
      case 'current_mode_update':
        this.options = this.options.map((option) =>
          option.id === CHOICES.mode && option.type === 'select'
            ? { ...option, currentValue: update.currentModeId }
            : option,
        )
        return
      case 'session_info_update': {
        const title = textOf(update.title).trim()
        if (title !== '') {
          this.conversation.title = title
          this.conversation.changed()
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
          // A background wake-up emitted text outside an active prompt request.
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
        return
    }
  }

  private handleToolUpdate(update: acp.ToolCall | acp.ToolCallUpdate): void {
    if (this.loading) this.flushReplay()
    else this.flushLive()
    const id = update.toolCallId
    const extra = fieldsOf(update)
    const rawName = textOf(extra.name)
    const rawTitle = textOf(update.title)
    const rawKind = textOf(update.kind)
    const rawInput = fieldsOf(update.rawInput ?? extra.args)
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
    if (rawName !== '') entry.name = rawName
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
      const diffs: AntigravityDiff[] = []
      const images: Picture[] = []
      for (const piece of update.content ?? []) {
        if (piece.type === 'diff') {
          diffs.push({ path: piece.path, oldText: piece.oldText, newText: piece.newText })
        } else if (piece.type === 'content') {
          if (piece.content.type === 'text') texts.push(piece.content.text)
          else if (piece.content.type === 'image') {
            images.push({ type: piece.content.mimeType, data: piece.content.data })
          }
        }
      }
      if (images.length > 0) this.pictures.set(id, images)
      const outputText = texts.length > 0 ? texts.join('\n') : rawOutputText(update.rawOutput)
      const edits = antigravityEditsOf(diffs)
      const rawOutput = fieldsOf(update.rawOutput)
      const meta: Record<string, unknown> = {}
      if (edits.length > 0) meta.edits = edits
      if (typeof rawOutput.exit_code === 'number') meta.exit = rawOutput.exit_code
      if (tool === 'run_command') meta.shell = process.platform === 'win32' ? 'ps1' : 'sh'
      if (entry.title !== '' && entry.title !== tool) meta.title = entry.title
      const result: ChatViewToolResult = {
        id,
        text: shortened(plain(outputText)),
        isError: update.status === 'failed',
        ...pictured(images.length),
        ...(Object.keys(meta).length > 0 && { result: meta }),
      }
      this.conversation.add([{ id: `${id}/result`, role: 'user', text: '', results: [result] }])
    }
    // agy no longer waits for the answer its question belonged to.
    if (update.status === 'completed' || update.status === 'failed') this.elicitations.get(id)?.()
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

  /** Applies an ACP config option if it differs from the current value. */
  private async pickIfDifferent(
    configId: string,
    value: string,
    reportErrors: boolean,
  ): Promise<boolean> {
    const option = this.option(configId)
    if (option?.type === 'select' && option.currentValue === value) return true
    try {
      const { configOptions } = await this.agent.request(
        acp.methods.agent.session.setConfigOption,
        { sessionId: this.id, configId, value },
      )
      this.options = configOptions
      return true
    } catch (error) {
      if (reportErrors) {
        const text = error instanceof Error ? error.message : String(error)
        this.conversation.add(errorRow(randomUUID(), text))
      }
      return false
    }
  }

  /** Enqueues a serialized config option change so concurrent switches never race. */
  private enqueuePick(choice: Choice, value: string): void {
    const configId = CHOICES[choice]
    this.picking = this.picking.then(async () => {
      const ok = await this.pickIfDifferent(configId, value, true)
      if (ok && choice === 'model') this.picked(this.id, value)
    })
  }

  /** Handles `/model <arg>`, `/effort <arg>`, or `/mode <arg>` when an argument is supplied. */
  private chooseInline(choice: Choice, arg: string): void {
    const values = valuesOf(this.option(CHOICES[choice]))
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
    const id = CHOICES[choice]
    const option = this.option(id)
    const values = valuesOf(option)
    if (values.length === 0) return
    const labels = values.map((value) =>
      value.group !== null && values.filter((other) => other.name === value.name).length > 1
        ? `${value.name} (${value.group.name})`
        : value.name,
    )
    const options = values.map(({ description }, index) => ({ label: labels[index]!, description }))
    const current =
      option?.type === 'select'
        ? labels[values.findIndex(({ value }) => value === option.currentValue)]
        : undefined
    const title = choice === 'mode' ? (option?.name ?? 'Mode') : this.given.words[choice]
    const questions = [{ id, question: title, options, current }]
    this.ask('choice', { questions }, [], true, (given) => {
      const [answer] = listOf((given as { answers?: unknown } | null)?.answers)
      const label = Array.isArray(answer?.selected) ? answer.selected[0] : undefined
      const value = values[labels.indexOf(String(label))]?.value
      if (value === undefined || label === current) return
      this.enqueuePick(choice, value)
    })
  }

  private ask(
    tool: string,
    input: Record<string, unknown>,
    suggestions: unknown[],
    isChoiceAsk: boolean,
    take: (given: unknown) => void,
  ): number {
    const id = (this.lastId += 1)
    this.pending.set(id, {
      isChoice: isChoiceAsk,
      answer: (given) => {
        this.settle(id)
        take(given)
      },
    })
    this.conversation.ask({ id, tool, input, agent: null, suggestions })
    return id
  }

  private settle(id: number): void {
    this.pending.delete(id)
    this.conversation.settle(id)
  }

  /**
   * Handles an ACP form elicitation: `agy acp` (1.5.15+) asks the questions of
   * its `ask_question` tool as one, tied to the call, and goes on in the same
   * turn once the form is accepted. Any other form is refused with an
   * invalid-params error, which has agy ask it in chat instead.
   */
  private elicited(
    request: acp.CreateElicitationRequest,
    withdrawn: AbortSignal,
  ): Promise<acp.CreateElicitationResponse> {
    if (request.mode !== 'form') return Promise.resolve({ action: 'decline' })
    const extra = fieldsOf(request)
    const form = antigravityAskForm(extra.requestedSchema)
    if (form === null) {
      return Promise.reject(
        acp.RequestError.invalidParams(undefined, 'Unrecognized form elicitation'),
      )
    }
    const toolCallId = textOf(extra.toolCallId)
    return new Promise((resolve) => {
      let isOver = false
      const finish = (response: acp.CreateElicitationResponse) => {
        if (isOver) return
        isOver = true
        withdrawn.removeEventListener('abort', cancel)
        if (this.elicitations.get(toolCallId) === cancel) this.elicitations.delete(toolCallId)
        resolve(response)
      }
      const cancel = () => {
        if (isOver) return
        this.settle(id)
        finish({ action: 'cancel' })
      }
      const id = this.ask('ask_question', { questions: form.questions }, [], false, (given) => {
        if (given === null) {
          finish({ action: 'cancel' })
          return
        }
        const answers = listOf((given as { answers?: unknown }).answers) as AntigravityFormAnswer[]
        const content = antigravityFormContent(form, answers)
        finish(
          Object.keys(content).length > 0 ? { action: 'accept', content } : { action: 'decline' },
        )
      })
      if (toolCallId !== '') this.elicitations.set(toolCallId, cancel)
      withdrawn.addEventListener('abort', cancel)
      if (withdrawn.aborted) cancel()
    })
  }

  /** Handles an ACP `session/request_permission` call from `agy acp`. */
  private permission(
    { toolCall, options }: acp.RequestPermissionRequest,
    withdrawn: AbortSignal,
  ): Promise<acp.RequestPermissionResponse> {
    if (this.given.skipsPermissions === true) {
      const allow =
        options.find(({ kind }) => kind === 'allow_always') ??
        options.find(({ kind }) => kind === 'allow_once')
      return Promise.resolve({
        outcome:
          allow === undefined
            ? { outcome: 'cancelled' }
            : { outcome: 'selected', optionId: allow.optionId },
      })
    }
    const extra = fieldsOf(toolCall)
    const tracked = this.calls.get(toolCall.toolCallId)
    const name =
      tracked?.name || textOf(extra.name) || textOf(toolCall.title) || toolCall.toolCallId
    const given =
      tracked !== undefined && Object.keys(tracked.input).length > 0
        ? tracked.input
        : fieldsOf(toolCall.rawInput ?? extra.args)
    const suggestions = options.filter(({ kind }) => kind === 'allow_always')
    return new Promise((resolve) => {
      const id = this.ask(name, { given }, suggestions, false, (decision) => {
        const option =
          decision === 'allow_always'
            ? (options.find(({ kind }) => kind === 'allow_always') ??
              options.find(({ kind }) => kind === 'allow_once'))
            : decision === 'allow_once'
              ? (options.find(({ kind }) => kind === 'allow_once') ??
                options.find(({ kind }) => kind === 'allow_always'))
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
    })
  }
}
