import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type * as acp from '@agentclientprotocol/sdk'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AcpSession } from '../shared/acp-session'
import { grokAskCard } from '../shared/grok-conversation'
import type { Agent, AgentEnd, AgentListener } from './agent'
import { Conversation } from './conversation'
import { GrokSession, normalizeGrokExt } from './grok'

type Message = Record<string, unknown>

/** A stand-in for `grok agent --no-leader stdio` driving `GrokSession` over ACP and its extensions. */
class GrokServer {
  listener!: AgentListener
  readonly requests: { method: string; params: Message }[] = []
  model = 'grok-4.5'
  effort = 'high'
  nativeMode: string | null = null
  authMethods: { id: string; name: string }[] = [{ id: 'cached_token', name: 'Cached token' }]
  modelState: unknown = {
    currentModelId: 'grok-4.5',
    availableModels: [
      {
        modelId: 'grok-4.5',
        name: 'Grok 4.5',
        _meta: { reasoningEfforts: ['low', 'medium', 'high', 'xhigh'], contextWindow: 200_000 },
      },
    ],
  }
  replayUpdates: acp.SessionUpdate[] = []
  compacted = 0
  /** Resolves or rejects the active `session/prompt` request. */
  finish: (reason: acp.StopReason | Error) => void = () => {}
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
        if (method === 'session/cancel') this.finish('cancelled')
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

  /** The methods asked and notified, in the order they went out. */
  order(): string[] {
    return this.requests.map(({ method }) => method)
  }

  get configOptions(): acp.SessionConfigOption[] {
    const options: acp.SessionConfigOption[] = [
      {
        id: 'model',
        name: 'Model',
        type: 'select',
        currentValue: this.model,
        options: ['grok-4.5', 'grok-code', 'hoot-claude-x', 'hoot-model-y'].map((value) => ({
          value,
          name: value,
        })),
      },
      {
        id: 'reasoning_effort',
        name: 'Reasoning effort',
        type: 'select',
        currentValue: this.effort,
        options: ['low', 'medium', 'high', 'xhigh'].map((value) => ({ value, name: value })),
      },
    ]
    if (this.nativeMode !== null) {
      options.push({
        id: 'mode',
        name: 'Mode',
        type: 'select',
        currentValue: this.nativeMode,
        options: ['default', 'auto', 'bypassPermissions', 'plan'].map((value) => ({
          value,
          name: value,
        })),
      })
    }
    return options
  }

  protected async answer(method: string, params: Message): Promise<unknown> {
    this.requests.push({ method, params })
    switch (method) {
      case 'initialize':
        return {
          protocolVersion: 1,
          authMethods: this.authMethods,
          _meta: { modelState: this.modelState },
        }
      case 'authenticate':
        return {}
      case 'session/new':
        return { sessionId: 'conv-1', configOptions: this.configOptions }
      case 'session/load':
      case 'session/resume': {
        for (const update of this.replayUpdates) this.emit(update)
        return { sessionId: params.sessionId, configOptions: this.configOptions }
      }
      case 'session/set_config_option': {
        const { configId, value } = params as { configId: string; value: string }
        if (configId === 'model') this.model = value
        else if (configId === 'reasoning_effort') {
          if (!['low', 'medium', 'high', 'xhigh'].includes(value)) {
            throw new Error(`Invalid effort: ${value}`)
          }
          this.effort = value
        }
        return { configOptions: this.configOptions }
      }
      case 'session/set_mode': {
        const { modeId } = params as { modeId: string }
        if (this.nativeMode !== null) this.nativeMode = modeId
        return {}
      }
      case 'session/prompt':
        return new Promise((resolve, reject) => {
          this.finish = (outcome) => {
            if (outcome instanceof Error) reject(outcome)
            else resolve({ stopReason: outcome })
          }
        })
      case '_x.ai/compact_conversation':
        this.compacted += 1
        return {}
      case '_x.ai/interject':
        return { status: 'queued' }
      default:
        throw new Error(`No ${method}`)
    }
  }
}

let server: GrokServer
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
    tool: 'grok',
    file: '/home/me/.grok/bin/grok',
    args: ['agent', '--no-leader', 'stdio'],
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

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

beforeEach(() => {
  server = new GrokServer()
  ipcFlag = undefined
  vi.stubEnv('XAI_API_KEY', '')
  vi.stubEnv('GROK_CODE_XAI_API_KEY', '')
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

function start(overrides: Partial<AcpSession> = {}) {
  const conversation = new Conversation()
  const sent = vi.fn<(conversation: string) => void>()
  const picked = vi.fn<(conversation: string, model: string) => void>()
  const session = new GrokSession(makeGiven(overrides), conversation, sent, picked)
  return { session, conversation, sent, picked }
}

describe('normalizeGrokExt', () => {
  it('strips the leading underscore and unwraps a wrapped method and its params', () => {
    expect(normalizeGrokExt('x.ai/ask_user_question', { sessionId: 's', questions: [] })).toEqual({
      method: 'x.ai/ask_user_question',
      params: { sessionId: 's', questions: [] },
    })
    expect(normalizeGrokExt('_x.ai/exit_plan_mode', { sessionId: 's' })).toEqual({
      method: 'x.ai/exit_plan_mode',
      params: { sessionId: 's' },
    })
    expect(
      normalizeGrokExt('_x.ai/ask_user_question', {
        method: 'x.ai/ask_user_question',
        params: { sessionId: 's', toolCallId: 't' },
      }),
    ).toEqual({ method: 'x.ai/ask_user_question', params: { sessionId: 's', toolCallId: 't' } })
  })
})

describe('GrokSession open', () => {
  it('initializes, authenticates with a cached token, creates the session, and applies model then effort', async () => {
    const { session, conversation, sent } = start({
      model: 'grok-code',
      effort: 'low',
      message: 'Hello',
    })
    expect(ipcFlag).toBe(false)
    await session.open()
    expect(conversation.isOpen).toBe(true)
    expect(server.asked('initialize')).toEqual([
      { protocolVersion: expect.any(Number), clientCapabilities: {} },
    ])
    expect(server.asked('authenticate')).toEqual([{ methodId: 'cached_token' }])
    expect(server.asked('session/new')).toEqual([{ cwd: process.cwd(), mcpServers: [] }])
    expect(server.asked('session/set_config_option')).toEqual([
      { sessionId: 'conv-1', configId: 'model', value: 'grok-code' },
      { sessionId: 'conv-1', configId: 'reasoning_effort', value: 'low' },
    ])
    expect(sent).toHaveBeenCalledWith('conv-1')
    expect(conversation.settings).toEqual({
      model: { provider: null, id: 'grok-code' },
      effort: 'low',
      mode: 'default',
      modes: ['default', 'auto', 'bypassPermissions', 'plan'],
    })
    expect(server.asked('session/prompt')).toEqual([
      { sessionId: 'conv-1', prompt: [{ type: 'text', text: 'Hello' }] },
    ])
    server.finish('end_turn')
    await settle()
    session.quit()
  })

  it('authenticates with an API key where one is in the environment and it is offered', async () => {
    vi.stubEnv('XAI_API_KEY', 'xai-key')
    server.authMethods = [
      { id: 'xai.api_key', name: 'API key' },
      { id: 'cached_token', name: 'Cached token' },
    ]
    const { session } = start()
    await session.open()
    expect(server.asked('authenticate')).toEqual([{ methodId: 'xai.api_key' }])
    session.quit()
  })

  it('asks for no account on a provider of the user’s, and sends no yolo flag unless YOLO is on', async () => {
    const { session } = start({ provider: 'hoot-p-relay', reportedAs: 'hoot-p-relay' })
    await session.open()
    expect(server.asked('authenticate')).toEqual([])
    expect(server.asked('session/new')).toEqual([{ cwd: process.cwd(), mcpServers: [] }])
    session.quit()

    server = new GrokServer()
    const yolo = start({ skipsPermissions: true })
    await yolo.session.open()
    expect(server.asked('session/new')).toEqual([
      { cwd: process.cwd(), mcpServers: [], _meta: { yoloMode: true } },
    ])
    expect(yolo.conversation.settings?.mode).toBe('bypassPermissions')
    yolo.session.quit()
  })

  it('replays a loaded conversation: thoughts, messages and tool calls merge as they came', async () => {
    server.replayUpdates = [
      { sessionUpdate: 'user_message_chunk', content: { type: 'text', text: 'Read a.ts' } },
      { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'I should ' } },
      { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'read it.' } },
      {
        sessionUpdate: 'agent_message_chunk',
        messageId: 'm1',
        content: { type: 'text', text: 'Reading ' },
      } as acp.SessionUpdate,
      {
        sessionUpdate: 'agent_message_chunk',
        messageId: 'm1',
        content: { type: 'text', text: 'now.' },
      } as acp.SessionUpdate,
      {
        sessionUpdate: 'tool_call',
        toolCallId: 't1',
        title: 'read_file',
        rawInput: { file_path: 'a.ts' },
        _meta: { 'x.ai/tool': { name: 'read_file', kind: 'read', label: 'Read file' } },
      } as unknown as acp.SessionUpdate,
      {
        sessionUpdate: 'tool_call_update',
        toolCallId: 't1',
        status: 'completed',
        content: [{ type: 'content', content: { type: 'text', text: 'const a = 1' } }],
      } as acp.SessionUpdate,
    ]
    const { session, conversation } = start({ conversation: 'conv-1' })
    await session.open()
    expect(server.asked('session/load')).toEqual([
      { sessionId: 'conv-1', cwd: process.cwd(), mcpServers: [] },
    ])
    expect(conversation.rows.map(({ role, text }) => ({ role, text }))).toEqual([
      { role: 'user', text: 'Read a.ts' },
      { role: 'thought', text: 'I should read it.' },
      { role: 'assistant', text: 'Reading now.' },
      { role: 'assistant', text: '' },
      { role: 'user', text: '' },
    ])
    expect(conversation.rows[3]?.uses).toEqual([
      { id: 't1', name: 'Read', input: { file_path: 'a.ts' } },
    ])
    expect(conversation.rows[4]?.results?.[0]).toMatchObject({ id: 't1', text: 'const a = 1' })
    session.quit()
  })

  it('falls back to session/resume where session/load is not supported', async () => {
    class NoLoadServer extends GrokServer {
      protected async answer(method: string, params: Message): Promise<unknown> {
        if (method === 'session/load') throw new Error('Method not found: session/load')
        if (method === 'session/resume') {
          this.requests.push({ method, params })
          return { sessionId: params.sessionId, configOptions: this.configOptions }
        }
        return super.answer(method, params)
      }
    }
    server = new NoLoadServer()
    const { session } = start({ conversation: 'conv-1', skipsPermissions: true })
    await session.open()
    expect(server.asked('session/resume')).toEqual([
      { sessionId: 'conv-1', cwd: process.cwd(), mcpServers: [], _meta: { yoloMode: true } },
    ])
    expect(server.asked('_x.ai/yolo_mode_changed')).toEqual([
      { sessionId: 'conv-1', yolo_mode: true, auto_mode: false },
    ])
    session.quit()
  })
})

describe('GrokSession streaming and tools', () => {
  it('streams thoughts and answers, and shows tool calls by their x.ai metadata and diff blocks', async () => {
    const { session, conversation } = start()
    await session.open()
    void session.send('Make a change')
    await settle()
    server.emit({
      sessionUpdate: 'agent_thought_chunk',
      content: { type: 'text', text: 'Let me edit it.' },
    })
    server.emit({
      sessionUpdate: 'agent_message_chunk',
      messageId: 'm1',
      content: { type: 'text', text: 'On it.' },
    } as acp.SessionUpdate)
    server.emit({
      sessionUpdate: 'tool_call',
      toolCallId: 't1',
      title: 'edit_file',
      rawInput: { path: 'src/a.ts' },
      _meta: { 'x.ai/tool': { name: 'edit_file', kind: 'edit', label: 'Edit a.ts' } },
    } as unknown as acp.SessionUpdate)
    server.emit({
      sessionUpdate: 'tool_call_update',
      toolCallId: 't1',
      status: 'completed',
      content: [
        { type: 'diff', path: 'src/a.ts', oldText: 'old\n', newText: 'new\n' },
        { type: 'content', content: { type: 'image', mimeType: 'image/png', data: 'aGk=' } },
      ],
    } as unknown as acp.SessionUpdate)
    server.emit({
      sessionUpdate: 'agent_message_chunk',
      messageId: 'm1',
      content: { type: 'text', text: ' Done.' },
    } as acp.SessionUpdate)
    server.finish('end_turn')
    await settle()

    expect(conversation.rows[0]).toMatchObject({ role: 'user', text: 'Make a change' })
    expect(conversation.rows[1]).toMatchObject({ role: 'thought', text: 'Let me edit it.' })
    const answer = conversation.rows.find((row) => row.role === 'assistant' && row.text !== '')
    expect(answer?.text).toContain('On it.')
    const use = conversation.rows.find((row) => row.uses !== undefined)
    expect(use?.uses).toEqual([
      {
        id: 't1',
        name: 'Edit',
        input: { path: 'src/a.ts' },
        began: expect.any(Number),
      },
    ])
    const result = conversation.rows.find((row) => row.results !== undefined)?.results?.[0]
    expect(result).toMatchObject({ id: 't1', isError: false, pictures: 1 })
    expect((result?.result as { edits?: unknown[] } | undefined)?.edits).toEqual([
      {
        path: 'src/a.ts',
        added: 1,
        removed: 1,
        places: [{ before: 'old\n', after: 'new\n' }],
      },
    ])
    expect(await session.picture('t1', 0)).toEqual({ type: 'image/png', data: 'aGk=' })
    session.quit()
  })

  it('keeps a specific tool name when a follow-up update carries only its kind', async () => {
    const { session, conversation } = start()
    await session.open()
    server.emit({
      sessionUpdate: 'tool_call',
      toolCallId: 'g1',
      title: 'grep',
      kind: 'search',
      rawInput: { pattern: 'foo' },
      _meta: { 'x.ai/tool': { name: 'grep', kind: 'search' } },
    } as unknown as acp.SessionUpdate)
    server.emit({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'g1',
      kind: 'search',
      status: 'completed',
      content: [{ type: 'content', content: { type: 'text', text: 'a.ts:1:foo' } }],
    } as unknown as acp.SessionUpdate)
    const uses = conversation.rows.filter((row) => row.uses !== undefined)
    expect(uses).toHaveLength(1)
    expect(uses[0]?.uses).toEqual([{ id: 'g1', name: 'Grep', input: { pattern: 'foo' } }])
    session.quit()
  })

  it('sends pictures with a message as image blocks', async () => {
    const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'hoot-grok-pic-'))
    try {
      const picture = path.join(folder, 'shot.png')
      await fs.writeFile(picture, Buffer.from('hi'))
      const { session, conversation, sent } = start()
      await session.open()
      await session.send('Look', [picture])
      await vi.waitFor(() => expect(server.asked('session/prompt')).toHaveLength(1))
      expect(sent).toHaveBeenCalledWith('conv-1')
      expect(conversation.rows[0]).toMatchObject({
        role: 'user',
        text: `Look @${picture}`,
      })
      expect(server.asked('session/prompt')).toEqual([
        {
          sessionId: 'conv-1',
          prompt: [
            { type: 'text', text: 'Look' },
            { type: 'image', mimeType: 'image/png', data: Buffer.from('hi').toString('base64') },
          ],
        },
      ])
      server.finish('end_turn')
      await settle()
      session.quit()
    } finally {
      await fs.rm(folder, { recursive: true, force: true })
    }
  })

  it('tracks context fill from usage updates and model context windows, including model updates', async () => {
    const { session, conversation } = start()
    await session.open()
    server.emit({ sessionUpdate: 'usage_update', used: 50_000, size: 200_000 } as acp.SessionUpdate)
    expect(conversation.context).toEqual({ percent: 25, tokens: 50_000, window: 200_000 })
    // Without a size, the window of the model comes from the model state.
    server.emit({ sessionUpdate: 'usage_update', used: 100_000 } as acp.SessionUpdate)
    expect(conversation.context).toEqual({ percent: 50, tokens: 100_000, window: 200_000 })
    server.listener.extNotified!('x.ai/models/update', {
      sessionId: 'conv-1',
      availableModels: [{ modelId: 'grok-4.5', contextWindow: 400_000 }],
    })
    server.emit({ sessionUpdate: 'usage_update', used: 100_000 } as acp.SessionUpdate)
    expect(conversation.context).toEqual({ percent: 25, tokens: 100_000, window: 400_000 })
    // Grok Build reports per-response tokens via _x.ai/session_notification rather than usage_update.
    server.listener.extNotified!('_x.ai/session_notification', {
      sessionId: 'conv-1',
      update: {
        sessionUpdate: 'response_started',
        input_tokens: 18_000,
        cache_read_input_tokens: 2_000,
      },
    })
    expect(conversation.context).toEqual({ percent: 5, tokens: 20_000, window: 400_000 })
    server.listener.extNotified!('_x.ai/session_notification', {
      sessionId: 'conv-1',
      update: {
        sessionUpdate: 'response_completed',
        usage: {
          input_tokens: 30_000,
          cache_read_input_tokens: 8_000,
          cache_creation_input_tokens: 1_500,
          output_tokens: 500,
        },
      },
    })
    expect(conversation.context).toEqual({ percent: 10, tokens: 40_000, window: 400_000 })
    server.listener.extNotified!('_x.ai/session_notification', {
      sessionId: 'conv-1',
      _meta: { totalTokens: 80_000 },
    })
    expect(conversation.context).toEqual({ percent: 20, tokens: 80_000, window: 400_000 })
    session.quit()
  })

  it('captures structured UserAnswered answers from rawOutput on AskUserQuestion completion', async () => {
    const { session, conversation } = start()
    await session.open()
    server.emit({
      sessionUpdate: 'tool_call',
      toolCallId: 'q1',
      title: 'Ask User',
      rawInput: {
        questions: [{ question: 'Pick a color?', options: [{ label: 'Blue' }, { label: 'Red' }] }],
      },
      _meta: { 'x.ai/tool': { name: 'ask_user_question', kind: 'other', label: 'Ask User' } },
    } as unknown as acp.SessionUpdate)
    server.emit({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'q1',
      status: 'completed',
      content: [
        {
          type: 'content',
          content: {
            type: 'text',
            text: 'User has answered your questions: "Pick a color?"="Blue".',
          },
        },
      ],
      rawOutput: {
        UserAnswered: {
          answers: [{ question: 'Pick a color?', options: ['Blue', 'Red'], picked: ['Blue'] }],
        },
      },
    } as unknown as acp.SessionUpdate)
    const result = conversation.rows.find((row) => row.results !== undefined)?.results?.[0]
    expect(result).toMatchObject({
      id: 'q1',
      isError: false,
      result: { answers: { 'Pick a color?': ['Blue'] }, title: 'Ask User' },
    })
    session.quit()
  })

  it('reads the title from session_info_update and commands from available_commands_update', async () => {
    const { session, conversation } = start()
    await session.open()
    server.emit({ sessionUpdate: 'session_info_update', title: 'Fix the bug' })
    expect(conversation.title).toBe('Fix the bug')
    server.emit({
      sessionUpdate: 'available_commands_update',
      availableCommands: [{ name: 'help', description: 'Show help' }],
    })
    expect(await session.commands()).toEqual([
      { name: 'model', description: 'Model' },
      { name: 'effort', description: 'Effort' },
      { name: 'mode', description: 'Mode' },
      { name: 'help', description: 'Show help' },
    ])
    session.quit()
  })

  it('shows a turn a hook denied as a notice, not as the user stopping it', async () => {
    const { session, conversation } = start()
    await session.open()
    void session.send('Do it')
    await settle()
    server.listener.extNotified!('x.ai/session_notification', {
      sessionId: 'conv-1',
      type: 'turn_completed',
      _meta: {
        cancellationCategory: 'HookDenied',
        cancellationContext: { reason: 'Blocked by a hook' },
      },
    })
    server.finish('cancelled')
    await settle()
    expect(conversation.rows.some((row) => row.role === 'stopped')).toBe(false)
    expect(conversation.rows.at(-1)).toMatchObject({
      role: 'notice',
      level: 'error',
      text: 'Blocked by a hook',
    })
    expect(conversation.went).toBe('error')
    session.quit()
  })

  it('wraps session updates that come as x.ai notifications', async () => {
    const { session, conversation } = start()
    await session.open()
    server.listener.extNotified!('_x.ai/session_notification', {
      method: 'x.ai/session_notification',
      params: {
        sessionId: 'conv-1',
        update: {
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: 'Background hello' },
        },
      },
    })
    expect(conversation.rows.at(-1)).toMatchObject({ role: 'assistant', text: 'Background hello' })
    session.quit()
  })
})

describe('GrokSession settings', () => {
  it('switches the model by its Hoot id, maps it to its config key, and reports the Hoot id picked', async () => {
    const { session, conversation, picked } = start({
      provider: 'hoot-p-relay',
      reportedAs: 'hoot-p-relay',
      model: 'claude-x',
      modelMap: { 'claude-x': 'hoot-claude-x', 'model-y': 'hoot-model-y' },
    })
    await session.open()
    // The initial model went by its config key.
    expect(server.asked('session/set_config_option')).toEqual([
      { sessionId: 'conv-1', configId: 'model', value: 'hoot-claude-x' },
    ])
    expect(conversation.settings?.model).toEqual({ provider: 'hoot-p-relay', id: 'claude-x' })
    expect(await session.setModel('hoot-p-relay', 'model-y')).toBe(true)
    expect(server.asked('session/set_config_option').at(-1)).toEqual({
      sessionId: 'conv-1',
      configId: 'model',
      value: 'hoot-model-y',
    })
    expect(picked).toHaveBeenLastCalledWith('conv-1', 'model-y')
    expect(conversation.settings?.model).toEqual({ provider: 'hoot-p-relay', id: 'model-y' })
    // Another provider cannot be run in this session.
    expect(await session.setModel('hoot-other', 'model-y')).toBe(false)
    session.quit()
  })

  it('switches the effort level, and refuses one the model does not offer', async () => {
    const { session, conversation } = start()
    await session.open()
    expect(await session.setEffort('xhigh')).toBe(true)
    expect(server.asked('session/set_config_option').at(-1)).toEqual({
      sessionId: 'conv-1',
      configId: 'reasoning_effort',
      value: 'xhigh',
    })
    expect(conversation.settings?.effort).toBe('xhigh')
    // Not offered: the agent refuses it, and nothing changes.
    expect(await session.setEffort('max')).toBe(false)
    expect(conversation.settings?.effort).toBe('xhigh')
    session.quit()
  })

  it('hot-switches default, auto and bypassPermissions with the yolo notification, and plan with set_mode', async () => {
    const { session, conversation } = start()
    await session.open()
    expect(await session.setMode('auto')).toBe(true)
    expect(server.asked('_x.ai/yolo_mode_changed').at(-1)).toEqual({
      sessionId: 'conv-1',
      yolo_mode: false,
      auto_mode: true,
    })
    expect(conversation.settings?.mode).toBe('auto')
    expect(await session.setMode('bypassPermissions')).toBe(true)
    expect(server.asked('_x.ai/yolo_mode_changed').at(-1)).toEqual({
      sessionId: 'conv-1',
      yolo_mode: true,
      auto_mode: false,
    })
    expect(await session.setMode('plan')).toBe(true)
    expect(server.asked('session/set_mode').at(-1)).toEqual({
      sessionId: 'conv-1',
      modeId: 'plan',
    })
    expect(conversation.settings?.mode).toBe('plan')
    // Leaving plan first leaves plan mode, then tells the permission mode.
    server.requests.length = 0
    expect(await session.setMode('auto')).toBe(true)
    expect(server.order()).toEqual(['session/set_mode', '_x.ai/yolo_mode_changed'])
    expect(server.asked('session/set_mode').at(-1)).toEqual({
      sessionId: 'conv-1',
      modeId: 'default',
    })
    expect(server.asked('_x.ai/yolo_mode_changed').at(-1)).toEqual({
      sessionId: 'conv-1',
      yolo_mode: false,
      auto_mode: true,
    })
    expect(conversation.settings?.mode).toBe('auto')
    session.quit()
  })

  it('passes modes through session/set_mode where the agent offers its own four', async () => {
    server.nativeMode = 'default'
    const { session, conversation } = start()
    await session.open()
    expect(conversation.settings?.modes).toEqual(['default', 'auto', 'bypassPermissions', 'plan'])
    expect(await session.setMode('bypassPermissions')).toBe(true)
    expect(server.asked('session/set_mode').at(-1)).toEqual({
      sessionId: 'conv-1',
      modeId: 'bypassPermissions',
    })
    expect(server.asked('_x.ai/yolo_mode_changed')).toEqual([])
    session.quit()
  })

  it('compacts by its extension, or by its compact command where it has none', async () => {
    const { session, conversation } = start()
    await session.open()
    expect(await session.compact()).toBe(true)
    expect(server.compacted).toBe(1)
    expect(conversation.isCompacting).toBe(false)
    session.quit()

    // A stand-in that has no extension: the message goes to its compact command.
    class NoCompact extends GrokServer {
      protected async answer(method: string, params: Message): Promise<unknown> {
        if (method === '_x.ai/compact_conversation') throw new Error('No such method')
        return super.answer(method, params)
      }
    }
    server = new NoCompact()
    const next = start()
    await next.session.open()
    void next.session.compact()
    await settle()
    expect(server.asked('session/prompt')).toEqual([
      { sessionId: 'conv-1', prompt: [{ type: 'text', text: '/compact' }] },
    ])
    server.finish('end_turn')
    await settle()
    next.session.quit()
  })

  it('switches the model, effort and mode from slash commands and picker cards', async () => {
    const { session, conversation } = start()
    await session.open()
    await session.send('/model grok-code')
    await settle()
    expect(server.asked('session/set_config_option').at(-1)).toEqual({
      sessionId: 'conv-1',
      configId: 'model',
      value: 'grok-code',
    })
    await session.send('/effort')
    const [ask] = conversation.asks
    expect(ask).toMatchObject({ tool: 'choice' })
    expect(grokAskCard(ask!)).toMatchObject({ kind: 'questions', passes: true })
    session.answer(ask!, { allow: true, answers: { Effort: 'medium' } })
    await settle()
    expect(server.asked('session/set_config_option').at(-1)).toEqual({
      sessionId: 'conv-1',
      configId: 'reasoning_effort',
      value: 'medium',
    })
    await session.send('/mode plan')
    await settle()
    expect(server.asked('session/set_mode').at(-1)).toEqual({ sessionId: 'conv-1', modeId: 'plan' })
    expect(conversation.asks).toEqual([])
    session.quit()
  })
})

function askQuestion(method: string, wrapped: boolean) {
  const params = {
    sessionId: 'conv-1',
    toolCallId: 'q1',
    questions: [
      {
        question: 'Which color?',
        header: 'Color',
        options: [
          { label: 'Red', description: 'Warm', preview: 'R' },
          { label: 'Green', description: 'Fresh' },
        ],
      },
    ],
    mode: 'default',
  }
  const signal = new AbortController().signal
  const response = wrapped
    ? server.listener.extRequested!(method, { method: 'x.ai/ask_user_question', params }, signal)
    : server.listener.extRequested!(method, params, signal)
  return { response, signal }
}

describe('GrokSession extension requests', () => {
  it('asks x.ai/ask_user_question directly or wrapped, and maps the answer back', async () => {
    const { session, conversation } = start()
    await session.open()
    const { response } = askQuestion('x.ai/ask_user_question', false)
    expect(conversation.asks).toHaveLength(1)
    const [ask] = conversation.asks
    expect(grokAskCard(ask!)).toMatchObject({
      kind: 'questions',
      questions: [{ question: 'Which color?', header: 'Color' }],
    })
    session.answer(ask!, { allow: true, answers: { 'Which color?': 'Red' } })
    await expect(response).resolves.toEqual({
      outcome: 'accepted',
      answers: { 'Which color?': ['Red'] },
      annotations: { 'Which color?': { preview: 'R' } },
    })

    // Wrapped, under the method with its leading underscore, and cancelled.
    const wrapped = askQuestion('_x.ai/ask_user_question', true)
    const [second] = conversation.asks
    session.answer(second!, { allow: false })
    await expect(wrapped.response).resolves.toEqual({ outcome: 'cancelled' })
    session.quit()
  })

  it('cancels a question when the request is withdrawn', async () => {
    const { session, conversation } = start()
    await session.open()
    const controller = new AbortController()
    const response = server.listener.extRequested!(
      'x.ai/ask_user_question',
      { sessionId: 'conv-1', questions: [{ question: 'Q?', options: [] }] },
      controller.signal,
    )
    expect(conversation.asks).toHaveLength(1)
    controller.abort()
    await expect(response).resolves.toEqual({ outcome: 'cancelled' })
    expect(conversation.asks).toEqual([])
    session.quit()
  })

  it('handles x.ai/exit_plan_mode: approve in a mode, change with words, abandon', async () => {
    const { session, conversation } = start()
    await session.open()
    await session.setMode('plan')
    server.requests.length = 0
    const signal = new AbortController().signal
    const approved = server.listener.extRequested!(
      'x.ai/exit_plan_mode',
      { sessionId: 'conv-1', toolCallId: 'p1', planContent: 'Do it' },
      signal,
    )
    expect(conversation.asks[0]).toMatchObject({
      tool: 'exit_plan_mode',
      input: { plan: 'Do it' },
    })
    expect(grokAskCard(conversation.asks[0]!)).toEqual({
      kind: 'plan',
      plan: 'Do it',
      modes: ['default', 'auto', 'bypassPermissions'],
      takesWords: false,
      stops: true,
    })
    session.answer(conversation.asks[0]!, { allow: true, mode: 'auto' })
    await expect(approved).resolves.toEqual({ outcome: 'approved' })
    expect(server.order()).toEqual(['_x.ai/yolo_mode_changed'])
    expect(server.asked('_x.ai/yolo_mode_changed').at(-1)).toEqual({
      sessionId: 'conv-1',
      yolo_mode: false,
      auto_mode: true,
    })
    expect(conversation.settings?.mode).toBe('auto')

    // Words on the plan, wrapped as the gateway may send them.
    const wrapped = server.listener.extRequested!(
      '_x.ai/exit_plan_mode',
      { method: 'x.ai/exit_plan_mode', params: { sessionId: 'conv-1', planContent: 'Plan two' } },
      signal,
    )
    session.changePlan(conversation.asks[0]!, 'smaller steps')
    await expect(wrapped).resolves.toEqual({ outcome: 'cancelled', feedback: 'smaller steps' })

    // Abandoned.
    const abandoned = server.listener.extRequested!(
      'x.ai/exit_plan_mode',
      { sessionId: 'conv-1', planContent: 'Plan three' },
      signal,
    )
    session.answer(conversation.asks[0]!, { allow: false })
    await expect(abandoned).resolves.toEqual({ outcome: 'abandoned' })
    session.quit()
  })

  it('declines MCP elicitations and refuses methods it does not know', async () => {
    const { session } = start()
    await session.open()
    const signal = new AbortController().signal
    await expect(
      server.listener.extRequested!('x.ai/mcp/elicit', { sessionId: 'conv-1' }, signal),
    ).resolves.toEqual({ outcome: 'decline' })
    await expect(
      server.listener.extRequested!('x.ai/something_else', { sessionId: 'conv-1' }, signal),
    ).rejects.toMatchObject({ message: expect.stringContaining('x.ai/something_else') })
    session.quit()
  })

  it('treats text typed on a plan as words on that plan', async () => {
    const { session, conversation } = start()
    await session.open()
    const signal = new AbortController().signal
    const response = server.listener.extRequested!(
      'x.ai/exit_plan_mode',
      { sessionId: 'conv-1', planContent: 'Plan' },
      signal,
    )
    void session.send('make it shorter')
    await expect(response).resolves.toEqual({ outcome: 'cancelled', feedback: 'make it shorter' })
    expect(conversation.asks).toEqual([])
    session.quit()
  })
})

function requestPermission(
  options = [
    { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' as const },
    { optionId: 'allow-always', name: 'Allow always', kind: 'allow_always' as const },
    { optionId: 'reject-once', name: 'Reject once', kind: 'reject_once' as const },
    { optionId: 'reject-always', name: 'Reject always', kind: 'reject_always' as const },
  ],
) {
  const signal = new AbortController().signal
  const response = server.listener.asked(
    {
      sessionId: 'conv-1',
      toolCall: {
        toolCallId: 't1',
        title: 'Run npm test',
        _meta: { 'x.ai/tool': { name: 'bash', kind: 'execute' } },
      },
      options,
    } as unknown as acp.RequestPermissionRequest,
    signal,
  )
  return { response, signal }
}

describe('GrokSession permissions', () => {
  it('asks the user, with the four decisions, and answers by the option picked', async () => {
    const { session, conversation } = start()
    await session.open()
    server.emit({
      sessionUpdate: 'tool_call',
      toolCallId: 't1',
      title: 'Run npm test',
      rawInput: { command: 'npm test' },
      _meta: { 'x.ai/tool': { name: 'bash', kind: 'execute' } },
    } as unknown as acp.SessionUpdate)
    const { response } = requestPermission()
    expect(conversation.asks).toHaveLength(1)
    expect(grokAskCard(conversation.asks[0]!)).toMatchObject({
      kind: 'approval',
      calls: [{ name: 'Bash', subject: 'npm test' }],
      always: { kind: 'these', these: ['Allow always'], session: true },
    })
    session.answer(conversation.asks[0]!, { allow: true, always: true })
    await expect(response).resolves.toEqual({
      outcome: { outcome: 'selected', optionId: 'allow-always' },
    })
    const second = requestPermission()
    session.answer(conversation.asks[0]!, { allow: false })
    await expect(second.response).resolves.toEqual({
      outcome: { outcome: 'selected', optionId: 'reject-once' },
    })
    session.quit()
  })

  it('allows on its own while the session is in bypassPermissions', async () => {
    const { session, conversation } = start({ skipsPermissions: true })
    await session.open()
    const { response } = requestPermission()
    await expect(response).resolves.toEqual({
      outcome: { outcome: 'selected', optionId: 'allow-always' },
    })
    expect(conversation.asks).toEqual([])
    session.quit()
  })
})

describe('GrokSession queue', () => {
  it('stops the running turn, gives back what was held, and sends what comes next', async () => {
    const { session, conversation } = start()
    await session.open()
    void session.send('first')
    await settle()
    await session.send('second')
    expect(await session.retract('second')).toBe(true)
    expect(await session.retract('second')).toBe(false)
    await session.send('third')
    expect(conversation.waiting).toEqual(['third'])
    const unread = await session.stop()
    expect(unread).toEqual(['third'])
    expect(conversation.waiting).toEqual([])
    await settle()
    expect(server.asked('session/cancel')).toEqual([{ sessionId: 'conv-1' }])
    expect(conversation.rows.at(-1)?.role).toBe('stopped')
    expect(conversation.went).toBe('idle')
    expect(server.asked('session/prompt')).toHaveLength(1)
    await session.send('fourth')
    await settle()
    expect(server.asked('session/prompt')).toHaveLength(2)
    expect(server.asked('session/prompt').at(-1)).toEqual({
      sessionId: 'conv-1',
      prompt: [{ type: 'text', text: 'fourth' }],
    })
    server.finish('end_turn')
    await settle()
    session.quit()
  })

  it('holds messages sent before the session is open, and sends them once it is', async () => {
    const { session, sent } = start({ message: 'early' })
    expect(sent).not.toHaveBeenCalled()
    await session.open()
    expect(server.asked('session/prompt')).toEqual([
      { sessionId: 'conv-1', prompt: [{ type: 'text', text: 'early' }] },
    ])
    server.finish('end_turn')
    await settle()
    session.quit()
  })

  it('holds a send during a turn, and Send now interjects it', async () => {
    const { session, conversation } = start()
    await session.open()
    void session.send('first')
    await settle()
    await session.send('second', [], 'queue')
    expect(conversation.waiting).toEqual(['second'])
    expect(await session.steer('second')).toBe('sent')
    expect(server.asked('_x.ai/interject')).toEqual([
      {
        sessionId: 'conv-1',
        text: 'second',
        content: [{ type: 'text', text: 'second' }],
      },
    ])
    expect(conversation.waiting).toEqual([])
    server.finish('end_turn')
    await settle()
    session.quit()
  })

  it('interjects a steered send during a turn, and still queues the others', async () => {
    const { session, conversation } = start()
    await session.open()
    void session.send('first')
    await settle()
    await session.send('second', [], 'queue')
    await session.send('third', [], 'steer')
    expect(conversation.waiting).toEqual(['second'])
    expect(server.asked('_x.ai/interject')).toEqual([
      {
        sessionId: 'conv-1',
        text: 'third',
        content: [{ type: 'text', text: 'third' }],
      },
    ])
    server.finish('end_turn')
    await settle()
    session.quit()
  })
})
