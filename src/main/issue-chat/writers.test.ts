import { describe, expect, it, vi } from 'vitest'
import type { ChatOutcome } from '../../shared/issue-chat'
import { ownProvider } from '../../shared/providers'
import { CODING_TOOL_IDS, type CodingToolId } from '../../shared/tools'
import type { JobTurn } from './turns'
import { IssueWriters, type HarnessWriters } from './writers'

/** A harness's writer that answers each turn with a reply naming the harness. */
const fakeWriter = (harness: CodingToolId) => ({
  send: vi.fn<(turn: unknown) => Promise<ChatOutcome>>(async () => ({
    kind: 'reply',
    text: `From ${harness}`,
  })),
  stop: vi.fn<(conversation: string) => Promise<void>>(async () => {}),
  forget: vi.fn<(conversation: string) => void>(),
  busy: vi.fn<() => boolean>(() => harness === 'pi'),
  close: vi.fn<() => void>(),
  warm: vi.fn<() => Promise<void>>(async () => {}),
})

const fakes = () =>
  Object.fromEntries(CODING_TOOL_IDS.map((harness) => [harness, fakeWriter(harness)])) as Record<
    CodingToolId,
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
    expect(writers.codex.send).toHaveBeenCalledWith({ ...turn, agent }, expect.any(Function))
    expect(writers.codex.forget).not.toHaveBeenCalled()
    for (const harness of ['opencode', 'claude', 'pi', 'antigravity'] as const) {
      expect(writers[harness].send).not.toHaveBeenCalled()
      expect(writers[harness].forget).toHaveBeenCalledWith('c1')
    }
    const model = { providerID: 'opencode', id: 'big-pickle', variant: null }
    await chat.send({ harness: 'opencode', model }, turn)
    expect(writers.opencode.send).toHaveBeenCalledWith({ ...turn, model }, expect.any(Function))
  })

  it('stops and forgets a conversation in every harness, and closes one harness or all', async () => {
    const writers = fakes()
    const chat = new IssueWriters(writers as unknown as HarnessWriters)
    await chat.stop('c1')
    chat.forget('c2')
    chat.close('claude')
    for (const harness of CODING_TOOL_IDS) {
      expect(writers[harness].stop).toHaveBeenCalledWith('c1')
      expect(writers[harness].forget).toHaveBeenCalledWith('c2')
      expect(writers[harness].close).toHaveBeenCalledTimes(harness === 'claude' ? 1 : 0)
    }
    expect(chat.busy('pi')).toBe(true)
    expect(chat.busy('codex')).toBe(false)
    chat.close()
    for (const harness of CODING_TOOL_IDS) {
      expect(writers[harness].close).toHaveBeenCalledTimes(harness === 'claude' ? 2 : 1)
    }
  })
})
