import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type * as acp from '@agentclientprotocol/sdk'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AcpSession } from '../shared/acp-session'
import { antigravityAskCard } from '../shared/antigravity-conversation'
import type { Agent, AgentEnd, AgentListener } from './agent'
import { AntigravitySession } from './antigravity'
import { Conversation } from './conversation'

type Message = Record<string, unknown>

/** A stand-in for `agy acp` driving `AntigravitySession` over the ACP interface. */
class AgyServer {
  listener!: AgentListener
  readonly requests: { method: string; params: Message }[] = []
  model = 'gemini-4-neon'
  effort = 'high'
  mode = 'default'
  replayUpdates: acp.SessionUpdate[] = []
  /** Resolves or rejects the prompt that carries the turn. */
  finish: (reason: acp.StopReason | Error) => void = () => {}
  /** The prompts still open, the one that carries the turn first. */
  readonly prompts: Array<{
    resolve: (value: { stopReason: acp.StopReason }) => void
    reject: (error: Error) => void
  }> = []
  /** Whether the next overlapping prompt is refused, as while a permission waits. */
  refusesSteer = false
  private end: (how: AgentEnd) => void = () => {}

  start(listener: AgentListener): Agent {
    this.listener = listener
    const ended = new Promise<AgentEnd>((resolve) => {
      this.end = resolve
    })
    return {
      request: ((method: string, params: Message) => this.answer(method, params)) as never,
      notify: (async (method: string, params: Message) => {
        this.requests.push({ method, params })
        this.finish('cancelled')
      }) as never,
      tell: () => {},
      ended,
      close: () => this.end({ code: 0, errors: '' }),
    }
  }

  emit(update: acp.SessionUpdate): void {
    this.listener.updated(update)
  }

  asked(method: string): Message[] {
    return this.requests.filter((each) => each.method === method).map(({ params }) => params)
  }

  private get configOptions(): acp.SessionConfigOption[] {
    const effortOptions =
      this.model === 'gemini-pro-orchestrator'
        ? []
        : [
            { value: 'low', name: 'Low' },
            { value: 'medium', name: 'Medium' },
            { value: 'high', name: 'High' },
            { value: 'xhigh', name: 'Extra' },
          ]
    return [
      {
        id: 'model',
        name: 'Model',
        type: 'select',
        currentValue: this.model,
        options: [
          { value: 'gemini-4-neon', name: 'Gemini Neon' },
          { value: 'gemini-helium', name: 'Gemini Helium' },
          { value: 'gemini-pro-orchestrator', name: 'Orchestrator (Carbon)' },
        ],
      },
      ...(effortOptions.length === 0
        ? []
        : [
            {
              id: 'thought_level',
              name: 'Thinking Level',
              type: 'select' as const,
              currentValue: this.effort,
              options: effortOptions,
            },
          ]),
      {
        id: 'mode',
        name: 'Mode',
        type: 'select',
        currentValue: this.mode,
        options: [
          { value: 'default', name: 'Default', description: 'Ask before edits and commands.' },
          { value: 'auto', name: 'Auto', description: 'Approve edits and safe commands.' },
          { value: 'plan', name: 'Plan', description: 'Plan before executing.' },
        ],
      },
    ]
  }

  private async answer(method: string, params: Message): Promise<unknown> {
    this.requests.push({ method, params })
    switch (method) {
      case 'initialize':
        return { protocolVersion: 1, agentCapabilities: { loadSession: true } }
      case 'session/new':
        return { sessionId: 'conv-1', configOptions: this.configOptions }
      case 'session/load': {
        for (const update of this.replayUpdates) this.emit(update)
        return { sessionId: params.sessionId, configOptions: this.configOptions }
      }
      case 'session/set_config_option': {
        const { configId, value } = params as { configId: string; value: string }
        if (configId === 'model') this.model = value
        else if (configId === 'thought_level') this.effort = value
        else if (configId === 'mode') this.mode = value
        return { configOptions: this.configOptions }
      }
      case 'session/prompt':
        return new Promise((resolve, reject) => {
          if (this.prompts.length > 0) {
            if (this.refusesSteer) {
              reject(new Error("Can't add this prompt"))
              return
            }
            // `agy acp` ends the prompt that carried the turn once it takes a steer.
            this.prompts.shift()!.resolve({ stopReason: 'end_turn' })
          }
          const pending = { resolve, reject }
          this.prompts.push(pending)
          this.finish = (outcome) => {
            const current = this.prompts.pop()
            if (current === undefined) return
            if (outcome instanceof Error) current.reject(outcome)
            else current.resolve({ stopReason: outcome })
          }
        })
      default:
        return {}
    }
  }
}

let server: AgyServer
let ipcFlag: boolean | undefined

vi.mock('./agent', () => ({
  startAgent: (
    _file: string,
    _args: readonly string[],
    listener: AgentListener,
    options?: { ipc?: boolean },
  ) => {
    ipcFlag = options?.ipc
    return server.start(listener)
  },
}))

const words = {
  starting: 'Starting',
  working: 'Working',
  stopped: 'Interrupted',
  compacted: 'Compacted',
  allow: 'Allow',
  deny: 'Deny',
  approvePlan: 'Approve',
  keepPlanning: 'Keep planning',
  model: 'Model',
  effort: 'Effort',
}

function makeGiven(overrides: Partial<AcpSession> = {}): AcpSession {
  return {
    tool: 'antigravity',
    file: '/usr/bin/agy',
    args: ['acp'],
    conversation: null,
    provider: null,
    reportedAs: null,
    model: null,
    effort: null,
    skipsPermissions: false,
    message: null,
    words,
    ...overrides,
  }
}

beforeEach(() => {
  server = new AgyServer()
  ipcFlag = undefined
})

afterEach(() => {
  vi.restoreAllMocks()
})

function makeSent() {
  return vi.fn<(conversation: string) => void>()
}

function makePicked() {
  return vi.fn<(conversation: string, model: string) => void>()
}

/** Has the stand-in agy ask a form elicitation, as it does for its `ask_question` tool. */
function askForm(
  schema: unknown,
  signal: AbortSignal = new AbortController().signal,
  toolCallId = 'q1',
): Promise<acp.CreateElicitationResponse> {
  return server.listener.elicited!(
    {
      sessionId: 'conv-1',
      toolCallId,
      mode: 'form',
      message: 'The agent has a question.',
      requestedSchema: schema,
    } as unknown as acp.CreateElicitationRequest,
    signal,
  )
}

describe('AntigravitySession', () => {
  it('starts without Node IPC, applies model then effort serially, and sends the initial message', async () => {
    const conversation = new Conversation()
    const sent = makeSent()
    const picked = makePicked()
    const session = new AntigravitySession(
      makeGiven({ model: 'gemini-helium', effort: 'low', message: 'Hello' }),
      conversation,
      sent,
      picked,
    )
    expect(ipcFlag).toBe(false)
    await session.open()
    expect(conversation.isOpen).toBe(true)
    expect(server.asked('session/set_config_option')).toEqual([
      { sessionId: 'conv-1', configId: 'model', value: 'gemini-helium' },
      { sessionId: 'conv-1', configId: 'thought_level', value: 'low' },
    ])
    expect(sent).toHaveBeenCalledWith('conv-1')
    expect(server.asked('session/prompt')).toEqual([
      { sessionId: 'conv-1', prompt: [{ type: 'text', text: 'Hello' }] },
    ])
    server.finish('end_turn')
    await Promise.resolve()
    session.quit()
  })

  it('skips thought_level when the selected model offers none', async () => {
    const conversation = new Conversation()
    const session = new AntigravitySession(
      makeGiven({ model: 'gemini-pro-orchestrator', effort: 'high' }),
      conversation,
      makeSent(),
      makePicked(),
    )
    await session.open()
    expect(server.asked('session/set_config_option')).toEqual([
      { sessionId: 'conv-1', configId: 'model', value: 'gemini-pro-orchestrator' },
    ])
    session.quit()
  })

  it('replays historical updates during session/load into conversation rows', async () => {
    server.replayUpdates = [
      {
        sessionUpdate: 'user_message_chunk',
        content: { type: 'text', text: 'Read hello.txt' },
      },
      {
        sessionUpdate: 'agent_thought_chunk',
        content: { type: 'text', text: 'Need to read the file.' },
      },
      {
        sessionUpdate: 'tool_call',
        toolCallId: 'call_1',
        status: 'completed',
        kind: 'edit',
        title: 'File /C:/work/hello.txt',
        rawInput: { Path: 'C:\\work\\hello.txt', Target: 'a', Replacement: 'b' },
        content: [{ type: 'diff', path: '/C:/work/hello.txt', oldText: 'a\n', newText: 'b\n' }],
        ...({ name: 'edit_file' } as object),
      } as acp.SessionUpdate,
      {
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text: 'Done.' },
      },
    ]
    const conversation = new Conversation()
    const session = new AntigravitySession(
      makeGiven({ conversation: 'conv-old' }),
      conversation,
      makeSent(),
      makePicked(),
    )
    await session.open()
    expect(server.asked('session/load')).toEqual([
      { sessionId: 'conv-old', cwd: process.cwd(), mcpServers: [] },
    ])
    expect(conversation.rows.map(({ role, text }) => [role, text])).toEqual([
      ['user', 'Read hello.txt'],
      ['thought', 'Need to read the file.'],
      ['assistant', ''],
      ['user', ''],
      ['assistant', 'Done.'],
    ])
    expect(conversation.rows[2]?.uses?.[0]).toMatchObject({ id: 'call_1', name: 'edit_file' })
    expect(conversation.rows[3]?.results?.[0]).toMatchObject({
      id: 'call_1',
      isError: false,
      result: {
        edits: [{ path: 'C:/work/hello.txt', added: 1, removed: 1 }],
      },
    })
    session.quit()
  })

  it('streams thoughts, tool calls with images, titles and answers in chronological order', async () => {
    const conversation = new Conversation()
    const session = new AntigravitySession(makeGiven(), conversation, makeSent(), makePicked())
    await session.open()
    await session.send('Check screenshot')

    server.emit({ sessionUpdate: 'session_info_update', title: 'Check screenshot title' })
    expect(conversation.title).toBe('Check screenshot title')

    server.emit({
      sessionUpdate: 'agent_thought_chunk',
      content: { type: 'text', text: 'Thinking...' },
    })
    expect(conversation.thought?.text).toBe('Thinking...')

    server.emit({
      sessionUpdate: 'tool_call',
      toolCallId: 'c1',
      status: 'in_progress',
      kind: 'read',
      title: 'Read image',
      rawInput: { Path: '/tmp/shot.png' },
      ...({ name: 'read_file' } as object),
    } as acp.SessionUpdate)
    // Thought was flushed to rows before the tool call.
    expect(conversation.thought).toBeNull()
    expect(conversation.rows.some((r) => r.role === 'thought' && r.text === 'Thinking...')).toBe(
      true,
    )

    server.emit({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'c1',
      status: 'completed',
      content: [
        { type: 'content', content: { type: 'image', mimeType: 'image/png', data: 'AAEC' } },
      ],
    })
    expect(await session.picture('c1', 0)).toEqual({ type: 'image/png', data: 'AAEC' })

    server.emit({
      sessionUpdate: 'agent_message_chunk',
      content: { type: 'text', text: 'All ' },
      ...({ messageId: 'step-1' } as object),
    } as acp.SessionUpdate)
    server.emit({
      sessionUpdate: 'agent_message_chunk',
      content: { type: 'text', text: 'good.' },
      ...({ messageId: 'step-1' } as object),
    } as acp.SessionUpdate)
    expect(conversation.answer?.text).toBe('All good.')

    server.finish('end_turn')
    await new Promise((r) => setTimeout(r, 10))
    expect(conversation.answer).toBeNull()
    expect(conversation.turn).toBeNull()
    expect(conversation.went).toBe('done')
    expect(conversation.rows.at(-1)).toMatchObject({ role: 'assistant', text: 'All good.' })
    session.quit()
  })

  it('lists config commands plus server slash commands and switches model via picker', async () => {
    const conversation = new Conversation()
    const picked = makePicked()
    const session = new AntigravitySession(makeGiven(), conversation, makeSent(), picked)
    await session.open()
    server.emit({
      sessionUpdate: 'available_commands_update',
      availableCommands: [{ name: 'compact', description: 'Compact conversation' }],
    })
    expect(await session.commands()).toEqual([
      { name: 'model', description: 'Model' },
      { name: 'effort', description: 'Effort' },
      { name: 'mode', description: 'Mode' },
      { name: 'compact', description: 'Compact conversation' },
    ])

    await session.send('/model')
    expect(conversation.asks).toHaveLength(1)
    const [ask] = conversation.asks
    session.answer(ask!, { allow: true, answers: { Model: 'Gemini Helium' } })
    await session.send('/mode plan')
    // Picking is serialized; wait for both config updates.
    await new Promise((r) => setTimeout(r, 10))
    expect(server.asked('session/set_config_option')).toEqual([
      { sessionId: 'conv-1', configId: 'model', value: 'gemini-helium' },
      { sessionId: 'conv-1', configId: 'mode', value: 'plan' },
    ])
    expect(picked).toHaveBeenCalledWith('conv-1', 'gemini-helium')
    session.quit()
  })

  it('handles permission requests interactively and auto-approves when skipsPermissions is true', async () => {
    const conversation = new Conversation()
    const session = new AntigravitySession(makeGiven(), conversation, makeSent(), makePicked())
    await session.open()

    const decision = server.listener.asked(
      {
        sessionId: 'conv-1',
        toolCall: {
          toolCallId: 'c1',
          title: 'echo hi',
          rawInput: { CommandLine: 'echo hi' },
          ...({ name: 'run_command' } as object),
        } as acp.ToolCallUpdate,
        options: [
          { optionId: 'allow', name: 'Allow', kind: 'allow_once' },
          { optionId: 'deny', name: 'Deny', kind: 'reject_once' },
        ],
      },
      new AbortController().signal,
    )
    expect(conversation.asks).toHaveLength(1)
    session.answer(conversation.asks[0]!, { allow: true })
    expect(await decision).toEqual({ outcome: { outcome: 'selected', optionId: 'allow' } })
    session.quit()

    // With skipsPermissions, permission requests resolve immediately without asking the user.
    const yoloConv = new Conversation()
    const yolo = new AntigravitySession(
      makeGiven({ skipsPermissions: true }),
      yoloConv,
      makeSent(),
      makePicked(),
    )
    await yolo.open()
    const autoDecision = await server.listener.asked(
      {
        sessionId: 'conv-1',
        toolCall: { toolCallId: 'c2', title: 'echo hi' },
        options: [
          { optionId: 'allow', name: 'Allow', kind: 'allow_once' },
          { optionId: 'deny', name: 'Deny', kind: 'reject_once' },
        ],
      },
      new AbortController().signal,
    )
    expect(yoloConv.asks).toHaveLength(0)
    expect(autoDecision).toEqual({ outcome: { outcome: 'selected', optionId: 'allow' } })
    yolo.quit()
  })

  it('tells agy it takes forms, asks its question forms in a card, and answers with the form content', async () => {
    const conversation = new Conversation()
    const session = new AntigravitySession(makeGiven(), conversation, makeSent(), makePicked())
    await session.open()
    expect(server.asked('initialize')[0]).toMatchObject({
      clientCapabilities: { elicitation: { form: {} } },
    })
    const schema = {
      type: 'object',
      properties: {
        q1: {
          type: 'string',
          title: 'Which color do I prefer?',
          oneOf: [
            { const: '1', title: 'Red' },
            { const: '2', title: 'Blue' },
          ],
        },
        q1_other: { type: 'string', title: 'Other' },
        q2: {
          type: 'array',
          title: 'Which fruits do I like?',
          items: {
            anyOf: [
              { const: '1', title: 'Apple' },
              { const: '2', title: 'Pear' },
              { const: '3', title: 'Plum' },
            ],
          },
        },
        q2_other: { type: 'string', title: 'Other' },
      },
    }
    const response = askForm(schema)
    expect(conversation.asks).toHaveLength(1)
    const [ask] = conversation.asks
    expect(ask!.tool).toBe('ask_question')
    expect(antigravityAskCard(ask!)).toEqual({
      kind: 'questions',
      questions: [
        {
          question: 'Which color do I prefer?',
          header: '',
          options: [
            { label: 'Red', description: '', preview: null },
            { label: 'Blue', description: '', preview: null },
          ],
          several: false,
        },
        {
          question: 'Which fruits do I like?',
          header: '',
          options: [
            { label: 'Apple', description: '', preview: null },
            { label: 'Pear', description: '', preview: null },
            { label: 'Plum', description: '', preview: null },
          ],
          several: true,
        },
      ],
    })
    session.answer(ask!, {
      allow: true,
      answers: {
        'Which color do I prefer?': 'Blue',
        'Which fruits do I like?': 'Apple, Plum, Kiwi',
      },
    })
    expect(await response).toEqual({
      action: 'accept',
      content: { q1: '2', q2: ['1', '3'], q2_other: 'Kiwi' },
    })
    expect(conversation.asks).toHaveLength(0)
    session.quit()
  })

  it('cancels a question form when the user cancels or agy ends its call, and declines other elicitations', async () => {
    const conversation = new Conversation()
    const session = new AntigravitySession(makeGiven(), conversation, makeSent(), makePicked())
    await session.open()
    const schema = {
      type: 'object',
      properties: {
        q1: { type: 'string', title: 'Pick one', oneOf: [{ const: 'a', title: 'A' }] },
      },
    }
    const cancelled = askForm(schema, new AbortController().signal, 'q1')
    session.answer(conversation.asks[0]!, { allow: false })
    expect(await cancelled).toEqual({ action: 'cancel' })

    const ended = askForm(schema, new AbortController().signal, 'q2')
    expect(conversation.asks).toHaveLength(1)
    server.emit({ sessionUpdate: 'tool_call_update', toolCallId: 'q2', status: 'failed' })
    expect(await ended).toEqual({ action: 'cancel' })
    expect(conversation.asks).toHaveLength(0)

    const withdrawn = new AbortController()
    const aborted = askForm(schema, withdrawn.signal, 'q3')
    withdrawn.abort()
    expect(await aborted).toEqual({ action: 'cancel' })
    expect(conversation.asks).toHaveLength(0)

    const url = server.listener.elicited!(
      {
        sessionId: 'conv-1',
        mode: 'url',
        message: 'Sign in',
        elicitationId: 'e1',
        url: 'https://example.com',
      } as unknown as acp.CreateElicitationRequest,
      new AbortController().signal,
    )
    expect(await url).toEqual({ action: 'decline' })

    const unknown = askForm(
      { type: 'object', properties: { token: { type: 'string', title: 'Token' } } },
      new AbortController().signal,
      'q4',
    )
    await expect(unknown).rejects.toMatchObject({ code: -32602 })
    expect(conversation.asks).toHaveLength(0)
    session.quit()
  })

  it('queues messages sent while busy, cancels on stop, and attaches images to prompt blocks', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hoot-agy-img-'))
    const imgPath = path.join(dir, 'shot.png')
    await fs.writeFile(imgPath, Buffer.from([1, 2, 3]))
    try {
      const conversation = new Conversation()
      const session = new AntigravitySession(makeGiven(), conversation, makeSent(), makePicked())
      await session.open()

      await session.send('Look at this', [imgPath])
      await new Promise((r) => setTimeout(r, 10))
      expect(server.asked('session/prompt')[0]).toEqual({
        sessionId: 'conv-1',
        prompt: [
          { type: 'text', text: 'Look at this' },
          { type: 'image', mimeType: 'image/png', data: 'AQID' },
        ],
      })

      await session.send('Follow up')
      expect(conversation.waiting).toEqual(['Follow up'])
      const unread = await session.stop()
      expect(unread).toEqual(['Follow up'])
      expect(server.asked('session/cancel')).toEqual([{ sessionId: 'conv-1' }])
      expect(conversation.rows.at(-1)).toMatchObject({ role: 'stopped' })
      session.quit()
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  })

  it('holds a send during a turn, and Send now prompts again', async () => {
    const conversation = new Conversation()
    const session = new AntigravitySession(makeGiven(), conversation, makeSent(), makePicked())
    await session.open()
    void session.send('first')
    await new Promise((r) => setTimeout(r, 10))
    await session.send('second', [], 'queue')
    expect(conversation.waiting).toEqual(['second'])
    expect(await session.steer('second')).toBe('sent')
    expect(server.asked('session/prompt')).toHaveLength(2)
    expect(conversation.waiting).toEqual([])
    server.finish('end_turn')
    session.quit()
  })

  it('prompts again for a steered send during a turn', async () => {
    const conversation = new Conversation()
    const session = new AntigravitySession(makeGiven(), conversation, makeSent(), makePicked())
    await session.open()
    void session.send('first')
    await new Promise((r) => setTimeout(r, 10))
    await session.send('second', [], 'queue')
    await session.send('third', [], 'steer')
    expect(conversation.waiting).toEqual(['second'])
    expect(server.asked('session/prompt')).toHaveLength(2)
    expect(server.asked('session/prompt')[1]).toEqual({
      sessionId: 'conv-1',
      prompt: [{ type: 'text', text: 'third' }],
    })
    server.finish('end_turn')
    session.quit()
  })

  it('leaves a steered message queued where Antigravity refuses the overlapping prompt', async () => {
    const conversation = new Conversation()
    const session = new AntigravitySession(makeGiven(), conversation, makeSent(), makePicked())
    await session.open()
    void session.send('first')
    await new Promise((r) => setTimeout(r, 10))
    await session.send('second', [], 'queue')
    server.refusesSteer = true
    expect(await session.steer('second')).toBe('queued')
    expect(conversation.waiting).toEqual(['second'])
    server.finish('end_turn')
    session.quit()
  })
})
