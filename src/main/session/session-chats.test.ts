import { expect, it } from 'vitest'
import type { ChatViewTool } from '../../shared/chat-view'
import type { ChatViewState } from '../../shared/ipc'
import { allChats, pictureIn, pictureResponse, type SessionChats } from './session-chats'

const state = (tool: ChatViewTool): ChatViewState => ({
  tool,
  status: 'idle',
  since: null,
  waitingFor: null,
  turn: null,
  asks: [],
})

const PICTURE = { type: 'image/png', bytes: new Uint8Array([1, 2, 3]) }

/** Stands in for the chat views of an agent, which has `id`; `calls` says what it was asked. */
function fakeChats(tool: ChatViewTool, id: string, calls: unknown[][]): SessionChats {
  const asked = (...call: unknown[]) => void calls.push([tool, ...call])
  return {
    list: () => ({ [id]: state(tool) }),
    open: (...given) => asked('open', ...given),
    close: (...given) => asked('close', ...given),
    draft: async (...given) => {
      asked('draft', ...given)
      return `a draft of ${tool}`
    },
    setDraft: async (...given) => {
      asked('setDraft', ...given)
      return true
    },
    send: async (...given) => {
      asked('send', ...given)
      return 'sent'
    },
    steer: async (...given) => {
      asked('steer', ...given)
      return 'sent'
    },
    retract: async (...given) => {
      asked('retract', ...given)
      return { isBack: true, rest: '' }
    },
    stop: async (...given) => {
      asked('stop', ...given)
      return `unread by ${tool}`
    },
    answer: (...given) => asked('answer', ...given),
    commands: async (...given) => {
      asked('commands', ...given)
      return []
    },
    picture: async (...given) => {
      asked('picture', ...given)
      return PICTURE
    },
  }
}

it('has the chat views of an agent work with its sessions, and those of the plugins with all others', async () => {
  const calls: unknown[][] = []
  const chats = allChats(fakeChats('claude', 'c1', calls), [
    { ...fakeChats('codex', 'x1', calls), has: (id) => id === 'x1' },
    { ...fakeChats('opencode', 'o1', calls), has: (id) => id === 'o1' },
  ])
  expect(chats.list()).toEqual({
    c1: state('claude'),
    x1: state('codex'),
    o1: state('opencode'),
  })
  for (const [tool, id] of [
    ['codex', 'x1'],
    ['opencode', 'o1'],
    ['claude', 'c1'],
    ['claude', 'unknown'],
  ] as const) {
    calls.length = 0
    chats.open(id, 400)
    chats.close(id)
    expect(await chats.draft(id)).toBe(`a draft of ${tool}`)
    expect(await chats.setDraft(id, 'text')).toBe(true)
    expect(await chats.send(id, 'Go on.')).toBe('sent')
    expect(await chats.retract(id, 'Later.')).toEqual({ isBack: true, rest: '' })
    expect(await chats.stop(id)).toBe(`unread by ${tool}`)
    chats.answer(id, 3, { allow: true })
    expect(await chats.commands(id)).toEqual([])
    expect(await chats.picture(id, 'c1', 2)).toBe(PICTURE)
    expect(calls).toEqual([
      [tool, 'open', id, 400],
      [tool, 'close', id],
      [tool, 'draft', id],
      [tool, 'setDraft', id, 'text'],
      [tool, 'send', id, 'Go on.'],
      [tool, 'retract', id, 'Later.'],
      [tool, 'stop', id],
      [tool, 'answer', id, 3, { allow: true }],
      [tool, 'commands', id],
      [tool, 'picture', id, 'c1', 2],
    ])
  }
})

it('gives the window a picture as the agent has it, and nothing that is none', async () => {
  const data = Buffer.from(PICTURE.bytes).toString('base64')
  for (const start of ['data:image/png;base64,', 'data:image/png;name=a.png;base64,']) {
    const response = pictureResponse(pictureIn(`${start}${data}`))
    expect(response.headers.get('Content-Type')).toBe('image/png')
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(PICTURE.bytes)
  }
  for (const uri of [
    '',
    'https://hoot.dev/a.png',
    'file:///a.png',
    'data:image/png,x',
    `data:text/html;base64,${data}`,
  ]) {
    expect(pictureIn(uri)).toBeNull()
  }
  expect(pictureResponse(null).status).toBe(404)
  expect(pictureResponse({ ...PICTURE, type: 'text/html' }).status).toBe(404)
})
