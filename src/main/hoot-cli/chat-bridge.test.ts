import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { CHAT_BRIDGE_HEADER, SESSION_HEADER } from '../../shared/hoot-cli'
import { ChatViews } from '../session/chat-views'
import { removeTestFolder } from '../test-support'
import {
  ChatBridge,
  chatBridgeFilePath,
  type ChatBridgeAddress,
  type ChatBridgeOptions,
} from './chat-bridge'
import { NOT_OPEN } from './chat-view-endpoint'

const SESSION = 'session-1'

let folder: string | null = null
let bridge: ChatBridge | null = null

afterEach(async () => {
  await bridge?.stop()
  bridge = null
  if (folder !== null) await removeTestFolder(folder)
  folder = null
})

/** Starts a bridge in a temporary folder, with a chat view of `SESSION` and no other. */
async function startBridge(chatViews: ChatBridgeOptions['chatViews']) {
  folder ??= fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-chat-bridge-'))
  const file = chatBridgeFilePath(folder)
  const started = new ChatBridge({
    file,
    hasSession: (sessionId) => sessionId === SESSION,
    chatViews,
  })
  await started.start()
  bridge = started
  return { file, address: JSON.parse(fs.readFileSync(file, 'utf8')) as ChatBridgeAddress }
}

/** What the chats of a bridge's sessions do, as the window would hear it. */
function startChats() {
  const views = new ChatViews({
    write: () => {},
    typed: () => {},
    tell: () => {},
    transcriptOf: () => null,
  })
  return views
}

/** Sends a request to the bridge at `address`, and returns its status and JSON answer. */
function request(
  address: ChatBridgeAddress,
  url: string,
  options: {
    method?: string
    token?: string | null
    session?: string | null
    body?: string
  } = {},
): Promise<{ status: number; answer: Record<string, unknown> }> {
  const { hostname, port } = new URL(address.url)
  const headers: Record<string, string> = {}
  if (options.token !== null) headers[CHAT_BRIDGE_HEADER] = options.token ?? address.token
  if (options.session !== null) {
    headers[SESSION_HEADER] = options.session ?? SESSION
  }
  return new Promise((resolve, reject) => {
    const sent = http.request(
      { hostname, port, path: url, method: options.method ?? 'POST', agent: false, headers },
      (response) => {
        const chunks: Buffer[] = []
        response.on('data', (chunk: Buffer) => chunks.push(chunk))
        response.on('end', () =>
          resolve({
            status: response.statusCode!,
            answer: JSON.parse(Buffer.concat(chunks).toString('utf8')),
          }),
        )
      },
    )
    sent.on('error', reject)
    sent.end(options.body)
  })
}

describe('ChatBridge', () => {
  const idle = { type: 'state', status: 'idle', waitingFor: null, turn: null }

  it("writes its loopback address and token, and answers the chat view's plugin", async () => {
    const views = startChats()
    const { address } = await startBridge(views)
    expect(address.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
    expect(address.token).toMatch(/^[0-9a-f]{64}$/)

    const next = await request(address, '/chat-view/next', {
      body: JSON.stringify({ connection: null, view: null }),
    })
    expect(next).toEqual({
      status: 200,
      answer: { ok: true, connection: expect.any(Number), view: null },
    })
    const { connection } = next.answer as { connection: number }
    const events = [{ ...idle, status: 'busy', turn: 't1' }]
    expect(
      await request(address, '/chat-view/events', {
        body: JSON.stringify({ connection, view: null, events }),
      }),
    ).toEqual({ status: 200, answer: { ok: true } })
    expect(views.list()).toMatchObject({ [SESSION]: { tool: 'claude', status: 'busy' } })
    // Not one that is not connected.
    const late = await request(address, '/chat-view/events', {
      body: JSON.stringify({ connection: connection + 1, view: null, events: [idle] }),
    })
    expect(late.status).toBe(409)
  })

  it('takes only the chat view routes, with its token and for a session it knows', async () => {
    const views = startChats()
    const { address } = await startBridge(views)
    const next = JSON.stringify({ connection: null, view: null })
    const body = JSON.stringify({ connection: 1, view: null, events: [idle] })

    // No token, or another of the same length or not.
    for (const token of [null, '0'.repeat(64), 'short'] as const) {
      expect((await request(address, '/chat-view/next', { token, body: next })).status).toBe(401)
    }
    // Only the chat view routes, by POST.
    for (const [method, url] of [
      ['POST', '/chat-view/rows'],
      ['POST', '/issues'],
      ['GET', '/chat-view/next'],
      ['DELETE', '/chat-view/events'],
    ] as const) {
      expect(
        await request(address, url, { method, body: method === 'POST' ? body : undefined }),
      ).toEqual({
        status: 404,
        answer: { ok: false, message: 'Hoot does not know this request.' },
      })
    }
    // The session it comes from, and the shape of the body.
    expect(await request(address, '/chat-view/next', { session: null, body: next })).toEqual({
      status: 400,
      answer: { ok: false, message: 'The request does not say which session it comes from.' },
    })
    expect(await request(address, '/chat-view/next', { session: 'other', body: next })).toEqual({
      status: 404,
      answer: { ok: false, message: NOT_OPEN },
    })
    expect(
      (await request(address, '/chat-view/next', { body: JSON.stringify({ view: null }) })).status,
    ).toBe(400)
    expect((await request(address, '/chat-view/next', { body: 'not JSON' })).status).toBe(400)
    expect(views.list()).toEqual({})
  })

  it('names a Hoot that started again, with another address and token, and leaves none when it stops', async () => {
    const first = startChats()
    const { file, address } = await startBridge(first)
    const next = JSON.stringify({ connection: null, view: null })
    expect((await request(address, '/chat-view/next', { body: next })).status).toBe(200)

    await bridge?.stop()
    bridge = null
    expect(fs.existsSync(file)).toBe(false)

    const second = startChats()
    const { address: again } = await startBridge(second)
    expect(again.token).not.toBe(address.token)
    expect(
      (await request(again, '/chat-view/next', { token: address.token, body: next })).status,
    ).toBe(401)
    expect((await request(again, '/chat-view/next', { body: next })).status).toBe(200)
  })

  it('waits for the sessions Hoot took in as it started before it knows any', async () => {
    const views = startChats()
    folder = fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-chat-bridge-'))
    let release!: () => void
    const prepared = new Promise<void>((resolve) => {
      release = resolve
    })
    let known = false
    const started = new ChatBridge({
      file: chatBridgeFilePath(folder),
      ready: prepared,
      hasSession: (sessionId) => known && sessionId === SESSION,
      chatViews: views,
    })
    await started.start()
    bridge = started
    const address = JSON.parse(
      fs.readFileSync(chatBridgeFilePath(folder), 'utf8'),
    ) as ChatBridgeAddress
    const next = JSON.stringify({ connection: null, view: null })
    const answered = request(address, '/chat-view/next', { body: next })
    await new Promise((resolve) => setTimeout(resolve, 20))
    known = true
    release()
    expect((await answered).status).toBe(200)
  })

  it('closes its server when it cannot write its file', async () => {
    const views = startChats()
    folder = fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-chat-bridge-'))
    const blocker = path.join(folder, 'not-a-folder')
    fs.writeFileSync(blocker, '')
    const started = new ChatBridge({
      file: path.join(blocker, 'chat-view-bridge.json'),
      hasSession: (sessionId) => sessionId === SESSION,
      chatViews: views,
    })
    bridge = started
    await expect(started.start()).rejects.toThrow(/EEXIST|ENOTDIR/)
    expect((started as unknown as { server: http.Server }).server.listening).toBe(false)
    await started.stop()
  })

  it('takes back what a caller asked once it disconnects, and refuses a body too large', async () => {
    const views = startChats()
    const { address } = await startBridge(views)
    await request(address, '/chat-view/next', {
      body: JSON.stringify({ connection: null, view: null }),
    })
    const { hostname, port } = new URL(address.url)
    const sent = http.request({
      hostname,
      port,
      path: '/chat-view/asks',
      method: 'POST',
      agent: false,
      headers: { [CHAT_BRIDGE_HEADER]: address.token, [SESSION_HEADER]: SESSION },
    })
    sent.on('error', () => {})
    sent.end(JSON.stringify({ skips: false, input: { tool_name: 'Bash' } }))
    await expect.poll(() => views.list()[SESSION]!.asks.length).toBe(1)
    sent.destroy()
    await expect.poll(() => views.list()[SESSION]!.asks.length).toBe(0)

    const tooLarge = await request(address, '/chat-view/events', {
      body: JSON.stringify({ pad: 'x'.repeat(8 * 1024 * 1024 + 1) }),
    })
    expect(tooLarge.status).toBe(413)
  })
})
