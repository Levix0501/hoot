import { describe, expect, it, vi } from 'vitest'
import type { ChatViewChange, ChatViewEvent, ChatViewRow } from '../../shared/chat-view'
import { ChatViewHub, WINDOW, type ChatViewHubOptions } from './chat-view-hub'
import type { SessionChats } from './session-chats'

function fakeChats() {
  return {
    list: vi.fn<SessionChats['list']>(() => ({})),
    open: vi.fn<SessionChats['open']>(),
    close: vi.fn<SessionChats['close']>(),
    draft: vi.fn<SessionChats['draft']>(async () => null),
    setDraft: vi.fn<SessionChats['setDraft']>(async () => true),
    send: vi.fn<SessionChats['send']>(async () => 'sent' as const),
    steer: vi.fn<SessionChats['steer']>(async () => 'sent' as const),
    retract: vi.fn<SessionChats['retract']>(async () => ({ isBack: false, rest: '' })),
    stop: vi.fn<SessionChats['stop']>(async () => ''),
    answer: vi.fn<SessionChats['answer']>(),
    commands: vi.fn<SessionChats['commands']>(async () => []),
    picture: vi.fn<SessionChats['picture']>(async () => null),
    change: vi.fn<(sessionId: string, change: ChatViewChange) => Promise<boolean>>(
      async () => true,
    ),
    compact: vi.fn<(sessionId: string) => Promise<boolean>>(async () => true),
  } satisfies SessionChats
}

function fakeRouting() {
  return {
    local: vi.fn<ChatViewHubOptions['tellLocal']>(),
    viewer: vi.fn<ChatViewHubOptions['tellViewer']>(),
    broadcast: vi.fn<ChatViewHubOptions['broadcast']>(),
    broadcastExcept: vi.fn<NonNullable<ChatViewHubOptions['broadcastExcept']>>(),
  }
}

function setup() {
  const chats = fakeChats()
  const routing = fakeRouting()
  const hub = new ChatViewHub(chats, {
    tellLocal: routing.local,
    tellViewer: routing.viewer,
    broadcast: routing.broadcast,
    broadcastExcept: routing.broadcastExcept,
  })
  return { chats, routing, hub }
}

const row = (id: string, role: ChatViewRow['role'] = 'assistant', text = ''): ChatViewRow => ({
  id,
  role,
  text,
})

describe('ChatViewHub', () => {
  it('opens and closes the underlying chat for a single viewer', () => {
    const { chats, routing, hub } = setup()
    hub.take('s1', [{ type: 'available', tool: 'claude' }])
    hub.open(WINDOW, 's1', 400)
    expect(chats.open).toHaveBeenCalledExactlyOnceWith('s1', 400)
    hub.take('s1', [{ type: 'rows', rows: [row('r1')], reset: true, earlier: false }])
    expect(routing.local).toHaveBeenLastCalledWith('s1', [
      { type: 'rows', rows: [row('r1')], reset: true, earlier: false },
    ])
    hub.close(WINDOW, 's1')
    expect(chats.close).toHaveBeenCalledExactlyOnceWith('s1')
  })

  it('clamps the rows asked for', () => {
    const { chats, hub } = setup()
    hub.open(WINDOW, 's1', 0)
    expect(chats.open).toHaveBeenLastCalledWith('s1', 1)
    hub.open(WINDOW, 's1', 1_000_000)
    expect(chats.open).toHaveBeenLastCalledWith('s1', 4_000)
  })

  it('keeps the underlying chat open while another viewer still shows it', () => {
    const { chats, routing, hub } = setup()
    hub.open(WINDOW, 's1', 400)
    hub.open('phone:1', 's1', 400)
    expect(chats.open).toHaveBeenCalledTimes(1)
    const events: ChatViewEvent[] = [
      { type: 'rows', rows: [row('r1')], reset: true, earlier: false },
    ]
    hub.take('s1', events)
    expect(routing.local).toHaveBeenCalledWith('s1', events)
    expect(routing.viewer).toHaveBeenCalledWith('phone:1', 's1', events)
    expect(routing.broadcast).not.toHaveBeenCalled()
    hub.close(WINDOW, 's1')
    expect(chats.close).not.toHaveBeenCalled()
    routing.local.mockClear()
    const later: ChatViewEvent[] = [
      { type: 'rows', rows: [row('r2')], reset: false, earlier: false },
    ]
    hub.take('s1', later)
    expect(routing.local).not.toHaveBeenCalled()
    expect(routing.viewer).toHaveBeenLastCalledWith('phone:1', 's1', later)
    hub.close('phone:1', 's1')
    expect(chats.close).toHaveBeenCalledExactlyOnceWith('s1')
  })

  it('gives a late viewer a snapshot of what is cached without reopening', () => {
    const { chats, routing, hub } = setup()
    hub.take('s1', [{ type: 'available', tool: 'claude' }])
    hub.open(WINDOW, 's1', 400)
    hub.take('s1', [
      { type: 'rows', rows: [row('r1'), row('r2')], reset: true, earlier: false },
      { type: 'thought', id: 't1', from: 0, text: 'Thinking', began: 1, ended: 2 },
      { type: 'answer', id: 1, from: 0, text: 'Hello' },
      { type: 'calls', uses: [{ id: 'c1', name: 'Read', input: {} }] },
      { type: 'queued', texts: ['Later'], retractable: 1 },
      {
        type: 'notices',
        began: [{ level: 'warning', text: 'Old', detail: '' }],
        now: [{ level: 'error', text: 'Now', detail: '. Fix it' }],
      },
      { type: 'offered', modes: ['default', 'acceptEdits'] },
      { type: 'written', tokens: 42 },
    ])
    expect(chats.open).toHaveBeenCalledTimes(1)
    routing.viewer.mockClear()
    hub.open('phone:1', 's1', 400)
    expect(chats.open).toHaveBeenCalledTimes(1)
    expect(routing.viewer).toHaveBeenCalledExactlyOnceWith('phone:1', 's1', [
      { type: 'rows', rows: [row('r1'), row('r2')], reset: true, earlier: false },
      { type: 'thought', id: 't1', from: 0, text: 'Thinking', began: 1, ended: 2 },
      { type: 'answer', id: 1, from: 0, text: 'Hello' },
      { type: 'calls', uses: [{ id: 'c1', name: 'Read', input: {} }] },
      { type: 'queued', texts: ['Later'], retractable: 1 },
      {
        type: 'notices',
        began: [{ level: 'warning', text: 'Old', detail: '' }],
        now: [{ level: 'error', text: 'Now', detail: '. Fix it' }],
      },
      { type: 'offered', modes: ['default', 'acceptEdits'] },
      { type: 'written', tokens: 42 },
    ])
    // Fewer rows than are cached: the last ones, marked as earlier.
    routing.viewer.mockClear()
    hub.open('phone:2', 's1', 1)
    expect(chats.open).toHaveBeenCalledTimes(1)
    expect(routing.viewer).toHaveBeenCalledWith('phone:2', 's1', [
      { type: 'rows', rows: [row('r2')], reset: true, earlier: true },
      { type: 'thought', id: 't1', from: 0, text: 'Thinking', began: 1, ended: 2 },
      { type: 'answer', id: 1, from: 0, text: 'Hello' },
      { type: 'calls', uses: [{ id: 'c1', name: 'Read', input: {} }] },
      { type: 'queued', texts: ['Later'], retractable: 1 },
      {
        type: 'notices',
        began: [{ level: 'warning', text: 'Old', detail: '' }],
        now: [{ level: 'error', text: 'Now', detail: '. Fix it' }],
      },
      { type: 'offered', modes: ['default', 'acceptEdits'] },
      { type: 'written', tokens: 42 },
    ])
  })

  it('reopens with more rows when a viewer asks for more', () => {
    const { chats, hub } = setup()
    hub.open(WINDOW, 's1', 400)
    hub.open('phone:1', 's1', 800)
    expect(chats.open).toHaveBeenCalledTimes(2)
    expect(chats.open).toHaveBeenLastCalledWith('s1', 800)
    // Another at no more than 800 does not open it again.
    hub.open('phone:2', 's1', 800)
    expect(chats.open).toHaveBeenCalledTimes(2)
  })

  it('waits for the first rows before giving a snapshot, then delivers them', () => {
    const { chats, routing, hub } = setup()
    hub.take('s1', [{ type: 'available', tool: 'claude' }])
    hub.open(WINDOW, 's1', 400)
    hub.open('phone:1', 's1', 400)
    expect(chats.open).toHaveBeenCalledExactlyOnceWith('s1', 400)
    expect(routing.viewer).not.toHaveBeenCalled()
    const events: ChatViewEvent[] = [
      { type: 'rows', rows: [row('r1')], reset: true, earlier: false },
    ]
    hub.take('s1', events)
    expect(routing.local).toHaveBeenCalledWith('s1', events)
    expect(routing.viewer).toHaveBeenCalledWith('phone:1', 's1', events)
  })

  it('closes every session a viewer had open when it leaves', () => {
    const { chats, hub } = setup()
    hub.open('phone:1', 's1', 400)
    hub.open('phone:1', 's2', 400)
    hub.open(WINDOW, 's2', 400)
    hub.viewerLeft('phone:1')
    expect(chats.close).toHaveBeenCalledExactlyOnceWith('s1')
    expect(chats.close).not.toHaveBeenCalledWith('s2')
    hub.viewerLeft(WINDOW)
    expect(chats.close).toHaveBeenCalledWith('s2')
  })

  it('broadcasts metadata to everyone and streams to subscribed viewers only', () => {
    const { routing, hub } = setup()
    hub.take('s1', [
      { type: 'available', tool: 'claude' },
      { type: 'state', status: 'busy', since: 1, waitingFor: null, turn: 't1' },
    ])
    expect(routing.broadcast).toHaveBeenCalledWith('s1', [
      { type: 'available', tool: 'claude' },
      { type: 'state', status: 'busy', since: 1, waitingFor: null, turn: 't1' },
    ])
    expect(routing.local).toHaveBeenCalledTimes(1)
    expect(routing.broadcastExcept).not.toHaveBeenCalled()
    hub.open('phone:1', 's1', 400)
    routing.viewer.mockClear()
    routing.broadcast.mockClear()
    routing.broadcastExcept.mockClear()
    const mixed: ChatViewEvent[] = [
      { type: 'state', status: 'busy', since: 2, waitingFor: null, turn: 't1' },
      { type: 'rows', rows: [row('r1')], reset: false, earlier: false },
    ]
    hub.take('s1', mixed)
    // Subscribed viewer gets the whole batch in order; others get metadata only.
    expect(routing.viewer).toHaveBeenCalledExactlyOnceWith('phone:1', 's1', mixed)
    expect(routing.broadcast).not.toHaveBeenCalled()
    expect(routing.broadcastExcept).toHaveBeenCalledExactlyOnceWith(new Set(['phone:1']), 's1', [
      mixed[0],
    ])
    // Local window is not subscribed: metadata only, no stream.
    expect(routing.local).toHaveBeenLastCalledWith('s1', [mixed[0]])
  })

  it('clears the cache when the tool goes away and reopens when it comes back', () => {
    const { chats, routing, hub } = setup()
    hub.open(WINDOW, 's1', 400)
    hub.take('s1', [
      { type: 'available', tool: 'claude' },
      { type: 'rows', rows: [row('r1')], reset: true, earlier: false },
    ])
    // Opening before the plugin connected registered a view; the tool
    // appearing asks for it again so the new plugin sees the viewer.
    expect(chats.open).toHaveBeenCalledTimes(2)
    routing.local.mockClear()
    hub.take('s1', [{ type: 'available', tool: null }])
    expect(routing.local).toHaveBeenLastCalledWith('s1', [{ type: 'available', tool: null }])
    // A viewer opening while the tool is gone does not get the stale rows.
    hub.open('phone:1', 's1', 400)
    expect(chats.open).toHaveBeenCalledTimes(3)
    expect(routing.viewer).not.toHaveBeenCalled()
    routing.local.mockClear()
    hub.take('s1', [{ type: 'available', tool: 'claude' }])
    expect(chats.open).toHaveBeenCalledTimes(4)
    expect(chats.open).toHaveBeenLastCalledWith('s1', 400)
    expect(routing.local).toHaveBeenLastCalledWith('s1', [{ type: 'available', tool: 'claude' }])
  })

  it('forgets a session', () => {
    const { chats, hub } = setup()
    hub.open(WINDOW, 's1', 400)
    hub.take('s1', [{ type: 'rows', rows: [], reset: true, earlier: false }])
    hub.forget('s1')
    hub.open(WINDOW, 's1', 400)
    expect(chats.open).toHaveBeenCalledTimes(2)
  })

  it('passes calls through to the underlying chats', async () => {
    const { chats, hub } = setup()
    await hub.send('s1', 'Hello')
    expect(chats.send).toHaveBeenCalledWith('s1', 'Hello')
    await hub.setDraft('s1', 'Hi')
    expect(chats.setDraft).toHaveBeenCalledWith('s1', 'Hi')
    await hub.answer('s1', 2, { allow: true })
    expect(chats.answer).toHaveBeenCalledWith('s1', 2, { allow: true })
    expect(hub.list()).toEqual({})
  })
})
