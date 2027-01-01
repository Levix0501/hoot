// Hoot's program for a session with DeepSeek Harness and Hoot's side of its
// chat view, with stand-ins for the harness and the window.
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { HootClient } from '../cli/client'
import {
  ChatViews,
  chatViewNextRequest,
  chatViewReport,
  type ChatViewNextAnswer,
} from '../main/session/chat-views'
import {
  EMPTY_CHAT_VIEW,
  withChatViewEvent,
  type ChatViewAnswer,
  type ChatViewAsk,
  type ChatViewContent,
} from '../shared/chat-view'
import { ChatLink } from './chat-link'
import { Conversation } from './conversation'
import type { Session } from './session'
import type { Terminal } from './terminal'

const SESSION = 'session-1'
const ends: (() => void)[] = []
afterEach(() => {
  for (const end of ends.splice(0)) end()
})

/** Hoot as it runs, with the window it tells. */
function startHoot() {
  let content: ChatViewContent = EMPTY_CHAT_VIEW
  const views = new ChatViews({
    write: () => {},
    typed: () => {},
    tell: (_id, events) => {
      content = events.reduce(withChatViewEvent, content)
    },
    transcriptOf: () => null,
  })
  const quit = new AbortController()
  ends.push(() => views.forget(SESSION))
  return {
    views,
    quit,
    /** How many reports are lost before one gets through. */
    lost: 0,
    content: () => content,
    texts: () => (content.rows ?? []).map(({ text }) => text),
  }
}
type Hoot = ReturnType<typeof startHoot>

/** Fails once Hoot quits, as every request of the program's does then. */
function gone(quit: AbortSignal): Promise<never> {
  return new Promise((_resolve, reject) => {
    const fail = () => reject(new Error('Hoot is not running.'))
    if (quit.aborted) fail()
    else quit.addEventListener('abort', fail, { once: true })
  })
}

/** The program, linked to the Hoot that `hoot` gives. */
function link(hoot: () => Hoot, tool: 'deepseek' | 'antigravity' | 'grok' = 'deepseek') {
  const client = {
    nextInChatView: (request: unknown): Promise<ChatViewNextAnswer> => {
      const { views, quit } = hoot()
      const next = views.next(SESSION, chatViewNextRequest.parse(request), quit.signal)
      return Promise.race([next, gone(quit.signal)])
    },
    tellChatView: async (report: unknown) => {
      const at = hoot()
      if (at.lost > 0) {
        at.lost -= 1
        throw new Error('Lost.')
      }
      const isTaken = await at.views.report(SESSION, chatViewReport.parse(report))
      if (!isTaken) throw new Error('409')
    },
  } as unknown as HootClient
  const conversation = new Conversation()
  conversation.isOpen = true
  const session = {
    send: vi.fn<Session['send']>(async () => true),
    retract: vi.fn<Session['retract']>(async (text) => {
      const { waiting } = conversation
      conversation.waiting = waiting.filter((other) => other !== text)
      conversation.changed()
      return waiting.includes(text)
    }),
    stop: vi.fn<Session['stop']>(async () => ['One', 'Two']),
    answer: vi.fn<(ask: ChatViewAsk, answer: ChatViewAnswer) => void>((ask) =>
      conversation.settle(ask.id),
    ),
    changePlan: vi.fn<Session['changePlan']>(),
    commands: async () => [{ name: 'compact', description: 'Compact' }],
    picture: async (call: string, index: number) =>
      call === 'c1' && index === 1 ? { type: 'image/png', data: 'AAEC' } : null,
    rewind: async (before: string) => {
      conversation.goBack(before)
      return true
    },
    quit: vi.fn<Session['quit']>(),
  }
  const terminal = { text: 'Half a thought' }
  new ChatLink(client, conversation, session, terminal as Terminal, tool).start()
  return { conversation, session, terminal }
}

const row = (text: string) => ({ id: text, role: 'assistant' as const, text })

describe('a DeepSeek Harness session', () => {
  it('is a chat, told from its last rows on, and what follows', async () => {
    const hoot = startHoot()
    const { conversation } = link(() => hoot)
    conversation.add(['a', 'b', 'c'].map(row))
    await expect.poll(() => hoot.views.list()[SESSION]?.tool).toBe('deepseek')
    hoot.views.open(SESSION, 2)
    await expect.poll(hoot.texts).toEqual(['b', 'c'])
    expect(hoot.content().earlier).toBe(true)
    conversation.setBusy(true)
    conversation.write('I ')
    conversation.write('will')
    conversation.waiting = ['And this']
    await expect.poll(() => hoot.content().answer?.text).toBe('I will')
    expect(hoot.content()).toMatchObject({ status: 'busy', turn: '1', queued: ['And this'] })
    conversation.write(' do it')
    await expect.poll(() => hoot.content().answer?.text).toBe('I will do it')
    conversation.hasWritten()
    conversation.add([row('I will do it.')])
    conversation.setBusy(false)
    await expect.poll(hoot.texts).toEqual(['b', 'c', 'I will do it.'])
    await expect.poll(() => hoot.content()).toMatchObject({ answer: null, status: 'idle' })
  })

  it('gives back a message its agent has yet to read', async () => {
    const hoot = startHoot()
    const { conversation, session } = link(() => hoot)
    await expect.poll(() => SESSION in hoot.views.list()).toBe(true)
    hoot.views.open(SESSION, 2)
    conversation.waiting = ['One', 'Two']
    conversation.changed()
    await expect
      .poll(() => hoot.content())
      .toMatchObject({ queued: ['One', 'Two'], retractable: 2 })
    expect(await hoot.views.retract(SESSION, 'One')).toEqual({ isBack: true, rest: '' })
    expect(hoot.content()).toMatchObject({ queued: ['Two'], retractable: 1 })
    session.retract.mockResolvedValueOnce(false)
    expect(await hoot.views.retract(SESSION, 'Two')).toEqual({ isBack: false, rest: '' })
  })

  it('goes back to before a message, and on from there', async () => {
    const hoot = startHoot()
    const { conversation } = link(() => hoot)
    conversation.add(['a', 'b', 'c', 'd'].map(row))
    await expect.poll(() => SESSION in hoot.views.list()).toBe(true)
    hoot.views.open(SESSION, 2)
    await expect.poll(hoot.texts).toEqual(['c', 'd'])
    expect(await hoot.views.rewind(SESSION, 'd')).toBe(true)
    // As many come before as it starts with.
    await expect.poll(hoot.texts).toEqual(['b', 'c'])
    expect(hoot.content().earlier).toBe(true)
    expect(await hoot.views.rewind(SESSION, 'b')).toBe(true)
    // What is said at once goes with what is left.
    conversation.add([row('e')])
    await expect.poll(hoot.texts).toEqual(['a', 'e'])
    expect(hoot.content().earlier).toBe(false)
  })

  it('has what the agent thinks and calls as it writes that', async () => {
    const hoot = startHoot()
    const { conversation } = link(() => hoot)
    await expect.poll(() => SESSION in hoot.views.list()).toBe(true)
    hoot.views.open(SESSION, 2)
    conversation.setBusy(true)
    conversation.think('Let me')
    await expect.poll(() => hoot.content().thought?.text).toBe('Let me')
    conversation.think(' see')
    conversation.call('c1', 'bash', '{"command":"ls"')
    await expect
      .poll(() => hoot.content())
      .toMatchObject({
        thought: { text: 'Let me see', ended: expect.any(Number) },
        calls: [{ id: 'c1', name: 'bash', input: { command: 'ls' } }],
      })
    conversation.writeAnew()
    await expect.poll(() => hoot.content()).toMatchObject({ thought: null, calls: [] })
  })

  it('works since each turn of its began, also where that is at once', async () => {
    const hoot = startHoot()
    const { conversation } = link(() => hoot)
    conversation.setBusy(true)
    await expect.poll(() => hoot.content().turn).toBe('1')
    const { since } = hoot.content()
    await new Promise((resolve) => setTimeout(resolve, 5))
    conversation.setBusy(false)
    conversation.setBusy(true)
    await expect.poll(() => hoot.content().turn).toBe('2')
    expect(hoot.content().since).toBeGreaterThan(since!)
    // As it sums the conversation up, also outside of a turn.
    const at = () => [hoot.content().status, hoot.content().turn, hoot.content().compacting]
    conversation.isCompacting = true
    conversation.changed()
    await expect.poll(at).toEqual(['busy', '2', true])
    conversation.setBusy(false)
    await expect.poll(at).toEqual(['idle', null, false])
    conversation.isCompacting = true
    conversation.changed()
    await expect.poll(at).toEqual(['busy', null, true])
  })

  it('is told all anew where something did not come through, and in a Hoot that started again', async () => {
    let hoot = startHoot()
    const { conversation } = link(() => hoot)
    conversation.add([row('a')])
    await expect.poll(() => SESSION in hoot.views.list()).toBe(true)
    hoot.lost = 1
    hoot.views.open(SESSION, 400)
    await expect.poll(hoot.texts).toEqual(['a'])
    const before = hoot
    hoot = startHoot()
    before.quit.abort()
    await expect.poll(() => SESSION in hoot.views.list()).toBe(true)
    hoot.views.open(SESSION, 400)
    conversation.add([row('b')])
    await expect.poll(hoot.texts).toEqual(['a', 'b'])
  })

  it('is given messages, and stopped, by the program', async () => {
    const hoot = startHoot()
    const { conversation, session } = link(() => hoot)
    await expect.poll(() => SESSION in hoot.views.list()).toBe(true)
    expect(await hoot.views.send(SESSION, 'Fix it')).toBe('sent')
    expect(session.send).toHaveBeenCalledExactlyOnceWith('Fix it')
    session.send.mockResolvedValueOnce(false)
    expect(await hoot.views.send(SESSION, 'Fix it')).toBe('refused')
    // Nothing to stop at rest.
    expect(await hoot.views.stop(SESSION)).toBe('')
    conversation.setBusy(true)
    await expect.poll(() => hoot.views.list()[SESSION]?.turn).toBe('1')
    expect(await hoot.views.stop(SESSION)).toBe('One\n\nTwo')
    expect(await hoot.views.commands(SESSION)).toEqual([
      { name: 'compact', description: 'Compact' },
    ])
  })

  it('gives the pictures its tools gave back, each as it is asked for', async () => {
    const hoot = startHoot()
    link(() => hoot)
    await expect.poll(() => SESSION in hoot.views.list()).toBe(true)
    const picture = { type: 'image/png', bytes: Buffer.from([0, 1, 2]) }
    expect(await hoot.views.picture(SESSION, 'c1', 1)).toEqual(picture)
    expect(await hoot.views.picture(SESSION, 'c1', 2)).toBeNull()
  })

  it('keeps what the user writes as they go from the terminal to the chat and back', async () => {
    const hoot = startHoot()
    const { terminal } = link(() => hoot)
    await expect.poll(() => SESSION in hoot.views.list()).toBe(true)
    expect(await hoot.views.draft(SESSION)).toBe('Half a thought')
    expect(await hoot.views.setDraft(SESSION, 'A whole one')).toBe(true)
    expect(terminal.text).toBe('A whole one')
  })

  it('asks in the chat, shown or not, until it is answered', async () => {
    const hoot = startHoot()
    const { conversation, session } = link(() => hoot)
    await expect.poll(() => SESSION in hoot.views.list()).toBe(true)
    const ask = { id: 3, tool: 'bash', input: { given: {} }, agent: null, suggestions: [] }
    conversation.setBusy(true)
    conversation.ask(ask)
    await expect
      .poll(() => hoot.views.list()[SESSION])
      .toMatchObject({
        status: 'waiting',
        waitingFor: 'bash',
        asks: [ask],
      })
    hoot.views.answer(SESSION, 3, { allow: true })
    await expect.poll(() => hoot.views.list()[SESSION]?.asks).toEqual([])
    expect(session.answer).toHaveBeenCalledExactlyOnceWith(ask, { allow: true })
    expect(hoot.content()).toMatchObject({ asks: [], status: 'busy' })
  })

  it('connects an Antigravity session, passes attached pictures, and stops its turn', async () => {
    const hoot = startHoot()
    const { conversation, session } = link(() => hoot, 'antigravity')
    await expect.poll(() => hoot.views.list()[SESSION]?.tool).toBe('antigravity')
    expect(await hoot.views.send(SESSION, 'Check this @/tmp/shot.png')).toBe('sent')
    expect(session.send).toHaveBeenCalledExactlyOnceWith('Check this', ['/tmp/shot.png'])
    conversation.setBusy(true)
    await expect.poll(() => hoot.views.list()[SESSION]?.turn).toBe('1')
    expect(await hoot.views.stop(SESSION)).toBe('One\n\nTwo')
  })

  it('connects a Grok Build session, passes attached pictures, and stops its turn', async () => {
    const hoot = startHoot()
    const { conversation, session } = link(() => hoot, 'grok')
    await expect.poll(() => hoot.views.list()[SESSION]?.tool).toBe('grok')
    expect(await hoot.views.send(SESSION, 'Check this @/tmp/shot.png')).toBe('sent')
    expect(session.send).toHaveBeenCalledExactlyOnceWith('Check this', ['/tmp/shot.png'])
    conversation.setBusy(true)
    await expect.poll(() => hoot.views.list()[SESSION]?.turn).toBe('1')
    expect(await hoot.views.stop(SESSION)).toBe('One\n\nTwo')
  })
})
