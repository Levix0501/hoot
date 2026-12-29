import { describe, expect, it, vi } from 'vitest'
import type { ChatActivity, ChatOutcome } from '../../shared/issue-chat'
import { ownProvider } from '../../shared/providers'
import { WRITER_TOOL_IDS, type WriterToolId } from '../../shared/tools'
import { askingTurn, type JobTurn } from './turns'
import { IssueWriters, type HarnessWriters } from './writers'

/** A harness's writer that answers each turn with a reply naming the harness. */
const fakeWriter = (harness: WriterToolId) => ({
  send: vi.fn<
    (
      turn: { conversation: string },
      onActivity: (activity: ChatActivity) => void,
      onText: (written: string) => void,
    ) => Promise<ChatOutcome>
  >(async () => ({ kind: 'reply', text: `From ${harness}` })),
  stop: vi.fn<(conversation: string) => Promise<void>>(async () => {}),
  forget: vi.fn<(conversation: string) => void>(),
  busy: vi.fn<() => boolean>(() => harness === 'pi'),
  close: vi.fn<() => void>(),
  warm: vi.fn<() => Promise<void>>(async () => {}),
})

const fakes = () =>
  Object.fromEntries(WRITER_TOOL_IDS.map((harness) => [harness, fakeWriter(harness)])) as Record<
    WriterToolId,
    ReturnType<typeof fakeWriter>
  >

const turn: JobTurn = {
  job: 'write',
  conversation: 'c1',
  picked: null,
  text: 'The total is wrong',
  draft: null,
  attachments: [],
  projects: [],
}

const agent = { provider: ownProvider('codex'), model: 'gpt-6.2-sol', effort: 'high' }

describe('IssueWriters', () => {
  it("sends a turn to the writer of the agent's harness, and forgets the conversation in the others", async () => {
    const writers = fakes()
    const chat = new IssueWriters(writers as unknown as HarnessWriters)
    await expect(chat.send({ harness: 'codex', agent }, turn)).resolves.toEqual({
      kind: 'reply',
      text: 'From codex',
    })
    expect(writers.codex.send).toHaveBeenCalledWith(
      { ...turn, agent },
      expect.any(Function),
      expect.any(Function),
    )
    expect(writers.codex.forget).not.toHaveBeenCalled()
    for (const harness of ['opencode', 'claude', 'pi', 'antigravity'] as const) {
      expect(writers[harness].send).not.toHaveBeenCalled()
      expect(writers[harness].forget).toHaveBeenCalledWith('c1')
    }
    const model = { providerID: 'opencode', id: 'big-pickle', variant: null }
    await chat.send({ harness: 'opencode', model }, turn)
    expect(writers.opencode.send).toHaveBeenCalledWith(
      { ...turn, model },
      expect.any(Function),
      expect.any(Function),
    )
  })

  it('asks an agent in a conversation of its own each time, telling what it has written so far', async () => {
    const writers = fakes()
    writers.codex.send.mockImplementation(async (_turn, _onActivity, onText) => {
      onText('Bon')
      return { kind: 'reply', text: 'Bonjour.' }
    })
    const chat = new IssueWriters(writers as unknown as HarnessWriters)
    const written: string[] = []
    const { signal } = new AbortController()
    const ask = () =>
      chat.ask({ harness: 'codex', agent }, 'Say hello.', signal, (text) => written.push(text))
    await expect(ask()).resolves.toBe('Bonjour.')
    await expect(ask()).resolves.toBe('Bonjour.')
    expect(written).toEqual(['Bon', 'Bon'])
    const conversations = writers.codex.send.mock.calls.map(([asked]) => asked.conversation)
    expect(new Set(conversations).size).toBe(2)
    expect(writers.codex.send.mock.calls[0]?.[0]).toEqual({
      ...askingTurn(conversations[0]!, 'Say hello.'),
      agent,
    })
    // Over with, as nothing goes on in it.
    for (const conversation of conversations) {
      expect(writers.codex.forget).toHaveBeenCalledWith(conversation)
    }
  })

  it('stops what it asks once told to, and passes on why an agent fails', async () => {
    const writers = fakes()
    const { promise: stopped, resolve: stop } = Promise.withResolvers<void>()
    writers.codex.send.mockImplementation(async () => {
      await stopped
      return { kind: 'stopped' }
    })
    writers.codex.stop.mockImplementation(async () => stop())
    const chat = new IssueWriters(writers as unknown as HarnessWriters)
    const control = new AbortController()
    const asked = chat.ask({ harness: 'codex', agent }, 'Say hello.', control.signal)
    control.abort()
    await expect(asked).rejects.toThrow('The question was stopped.')
    const conversation = writers.codex.send.mock.calls[0]?.[0].conversation
    expect(writers.codex.stop).toHaveBeenCalledWith(conversation)

    writers.codex.send.mockRejectedValue(new Error('Not signed in.'))
    await expect(
      chat.ask({ harness: 'codex', agent }, 'Say hello.', new AbortController().signal),
    ).rejects.toThrow('Not signed in.')
  })

  it('stops and forgets a conversation in every harness, and closes one harness or all', async () => {
    const writers = fakes()
    const chat = new IssueWriters(writers as unknown as HarnessWriters)
    await chat.stop('c1')
    chat.forget('c2')
    chat.close('claude')
    for (const harness of WRITER_TOOL_IDS) {
      expect(writers[harness].stop).toHaveBeenCalledWith('c1')
      expect(writers[harness].forget).toHaveBeenCalledWith('c2')
      expect(writers[harness].close).toHaveBeenCalledTimes(harness === 'claude' ? 1 : 0)
    }
    expect(chat.busy('pi')).toBe(true)
    expect(chat.busy('codex')).toBe(false)
    // None of its agents write issues.
    expect(chat.busy('deepseek')).toBe(false)
    chat.close()
    for (const harness of WRITER_TOOL_IDS) {
      expect(writers[harness].close).toHaveBeenCalledTimes(harness === 'claude' ? 2 : 1)
    }
  })
})
