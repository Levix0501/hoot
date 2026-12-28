import { once } from 'node:events'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WebSocketServer, type WebSocket } from 'ws'
import type { Fields } from '../../shared/conversation-parts'
import { removeTestFolder } from '../test-support'
import { CodexError, connectToCodex, type CodexListener } from './codex-client'

let folder: string
/** Ends what the test started. */
const ends: (() => unknown)[] = []

beforeEach(() => {
  folder = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-codex-client-')))
})

afterEach(async () => {
  for (const end of ends.splice(0)) end()
  await removeTestFolder(folder)
})

/** Stands in for the app server of a Codex, which answers a request by its method: with a result, or by failing. */
async function startServer(results: Record<string, unknown> = {}) {
  const socket = path.join(folder, 's.sock')
  const server = http.createServer()
  const sockets = new WebSocketServer({ server })
  const heard: Fields[] = []
  const clients: WebSocket[] = []
  sockets.on('connection', (client) => {
    clients.push(client)
    client.on('message', (data) => {
      const message = JSON.parse(String(data)) as { id?: number; method?: string }
      heard.push(message)
      const { id, method = '' } = message
      if (id === undefined || method === '') return
      const result = method in results ? results[method] : {}
      if (result === undefined) return
      const answer = result instanceof Error ? { error: { message: result.message } } : { result }
      client.send(JSON.stringify({ id, ...answer }))
    })
  })
  await once(server.listen(socket), 'listening')
  ends.push(() => {
    for (const client of clients) client.terminate()
    server.close()
  })
  return {
    socket,
    heard,
    tell: (message: object) => clients.at(-1)!.send(JSON.stringify(message)),
    drop: () => clients.at(-1)!.terminate(),
  }
}

const listener = () => ({
  notified: vi.fn<CodexListener['notified']>(),
  asked: vi.fn<CodexListener['asked']>(),
  closed: vi.fn<CodexListener['closed']>(),
})

// Not on Windows, where Node.js connects to no socket of Codex's.
describe.skipIf(process.platform === 'win32')('a connection to the server of a Codex', () => {
  it('says who it is, that a person answers there, and what it does not need to be told', async () => {
    const { socket, heard } = await startServer()
    await connectToCodex(socket, listener(), '1.2.3')
    await expect.poll(() => heard.length).toBe(2)
    expect(heard[0]).toMatchObject({
      method: 'initialize',
      params: {
        clientInfo: { name: 'hoot', version: '1.2.3' },
        capabilities: {
          experimentalApi: true,
          requiredHumanApproval: true,
          optOutNotificationMethods: expect.arrayContaining(['thread/tokenUsage/updated']),
        },
      },
    })
    expect(heard[1]).toEqual({ method: 'initialized' })
  })

  it('goes where a link leads, whose own path is too long to connect to', async () => {
    const { socket } = await startServer()
    const deep = path.join(folder, 'a folder with a long name '.repeat(5))
    fs.mkdirSync(deep)
    fs.symlinkSync(socket, path.join(deep, 'codex.sock'))
    await expect(
      connectToCodex(path.join(deep, 'codex.sock'), listener(), '1.2.3'),
    ).resolves.toBeDefined()
  })

  it('has the server do something, and says why it did not', async () => {
    const { socket, heard } = await startServer({
      'thread/read': { thread: { id: 't1' } },
      'turn/start': new Error('cannot steer a review turn'),
    })
    const connection = await connectToCodex(socket, listener(), '1.2.3')
    expect(await connection.request('thread/read', { threadId: 't1' })).toEqual({
      thread: { id: 't1' },
    })
    expect(heard.at(-1)).toMatchObject({ method: 'thread/read', params: { threadId: 't1' } })
    await expect(connection.request('turn/start', {})).rejects.toThrow(
      new CodexError('turn/start: cannot steer a review turn'),
    )
  })

  it('passes on what happens and what the server asks, and gives it answers', async () => {
    const { socket, heard, tell } = await startServer()
    const told = listener()
    const connection = await connectToCodex(socket, told, '1.2.3')
    tell({ method: 'turn/started', params: { threadId: 't1' } })
    tell({ id: 0, method: 'item/commandExecution/requestApproval', params: { itemId: 'i1' } })
    await expect.poll(() => told.asked.mock.calls).toHaveLength(1)
    expect(told.notified.mock.calls).toEqual([['turn/started', { threadId: 't1' }]])
    expect(told.asked.mock.calls).toEqual([
      [0, 'item/commandExecution/requestApproval', { itemId: 'i1' }],
    ])
    connection.reply(0, { decision: 'accept' })
    await expect.poll(() => heard.at(-1)).toEqual({ id: 0, result: { decision: 'accept' } })
  })

  it('tells that it is gone, and fails what was asked, but not as it is closed here', async () => {
    const { socket, drop } = await startServer({ 'thread/read': undefined })
    const told = listener()
    const lost = await connectToCodex(socket, told, '1.2.3')
    const asked = lost.request('thread/read', {})
    drop()
    await expect(asked).rejects.toThrow(CodexError)
    expect(told.closed).toHaveBeenCalledOnce()

    const closed = await connectToCodex(socket, told, '1.2.3')
    const waits = closed.request('thread/read', {})
    closed.close()
    await expect(waits).rejects.toThrow(CodexError)
    expect(told.closed).toHaveBeenCalledOnce()
  })

  it('fails where there is no server, or one that takes no clients', async () => {
    await expect(
      connectToCodex(path.join(folder, 'none.sock'), listener(), '1.2.3'),
    ).rejects.toMatchObject({ code: 'ENOENT' })
    const { socket } = await startServer({ initialize: new Error('too many clients') })
    const told = listener()
    await expect(connectToCodex(socket, told, '1.2.3')).rejects.toThrow('too many clients')
    expect(told.closed).not.toHaveBeenCalled()
  })
})
