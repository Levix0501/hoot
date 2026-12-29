import { once } from 'node:events'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { connectToOpenCode, OpenCodeError, type OpenCodeListener } from './opencode-client'

/** Ends what the test started. */
const ends: (() => unknown)[] = []

afterEach(() => {
  for (const end of ends.splice(0)) end()
  vi.restoreAllMocks()
})

const AUTHORIZATION = `Basic ${Buffer.from('opencode:secret').toString('base64')}`
const CONNECTED = 'data: {"id":"evt_0","type":"server.connected","data":{}}\n\n'

/** Stands in for a server of OpenCode's, which begins to tell what happens with `greeting`. */
async function startServer(greeting = CONNECTED) {
  const heard: { method?: string; url?: string; authorization?: string; body: string }[] = []
  const streams: http.ServerResponse[] = []
  const server = http.createServer(async (request, response) => {
    let body = ''
    for await (const chunk of request) body += String(chunk)
    const { method, url, headers } = request
    heard.push({ method, url, authorization: headers.authorization, body })
    if (headers.authorization !== AUTHORIZATION) {
      response.writeHead(401)
      response.end()
    } else if (url === '/api/event') {
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.write(greeting)
      streams.push(response)
    } else if (url === '/api/none') {
      response.writeHead(404, { 'content-type': 'application/json' })
      response.end('{"message":"Session not found"}')
    } else if (url === '/api/nothing') {
      response.writeHead(204)
      response.end()
    } else response.end('{"data":{"id":"s1"}}')
  })
  // A port the system picks, which nothing else has.
  await once(server.listen(0, '127.0.0.1'), 'listening')
  ends.push(() => {
    server.closeAllConnections()
    server.close()
  })
  const { port } = server.address() as AddressInfo
  return {
    server: { url: `http://127.0.0.1:${port}`, password: 'secret' },
    heard,
    streams,
  }
}

const listener = () => ({
  happened: vi.fn<OpenCodeListener['happened']>(),
  closed: vi.fn<OpenCodeListener['closed']>(),
})

/** An event as the server tells it. */
function event(id: string, text: string): string {
  const told = { id, type: 'x', created: 5, data: { text }, location: { directory: '/w' } }
  return `data: ${JSON.stringify(told)}\n\n`
}

describe('a connection to a server of OpenCode’s', () => {
  it('has it do things, with its password, and says why where it does not', async () => {
    const { server, heard } = await startServer()
    const connection = await connectToOpenCode(server, listener())
    ends.push(() => connection.close())
    expect(await connection.request('GET', '/api/session/s1')).toEqual({ data: { id: 's1' } })
    expect(await connection.request('POST', '/api/nothing', { text: 'hi' })).toEqual({})
    const refused = connection.request('DELETE', '/api/none')
    await expect(refused).rejects.toThrow('Session not found')
    await expect(refused).rejects.toBeInstanceOf(OpenCodeError)
    await expect(refused).rejects.toMatchObject({ status: 404 })
    const authorization = AUTHORIZATION
    expect(heard).toEqual([
      { method: 'GET', url: '/api/event', authorization, body: '' },
      { method: 'GET', url: '/api/session/s1', authorization, body: '' },
      { method: 'POST', url: '/api/nothing', authorization, body: '{"text":"hi"}' },
      { method: 'DELETE', url: '/api/none', authorization, body: '' },
    ])
  })

  it('tells what happens, however it is cut on its way', async () => {
    const { server, streams } = await startServer(`: heartbeat\n\n${CONNECTED}`)
    const heard = listener()
    const connection = await connectToOpenCode(server, heard)
    ends.push(() => connection.close())
    const bytes = Buffer.from(`${event('evt_1', 'über')}: heartbeat\n\n${event('evt_2', '猫头鹰')}`)
    // In the middle of a letter, and of an event.
    for (const [from, to] of [
      [0, bytes.indexOf('ü') + 1],
      [bytes.indexOf('ü') + 1, bytes.indexOf('猫') + 1],
      [bytes.indexOf('猫') + 1, bytes.length],
    ]) {
      streams[0]!.write(bytes.subarray(from, to))
      await new Promise((resolve) => {
        setTimeout(resolve, 20)
      })
    }
    await vi.waitFor(() => expect(heard.happened.mock.calls.flat(2)).toHaveLength(3))
    expect(heard.happened.mock.calls.flat(2).slice(1)).toEqual([
      { id: 'evt_1', type: 'x', created: 5, data: { text: 'über' }, folder: '/w' },
      { id: 'evt_2', type: 'x', created: 5, data: { text: '猫头鹰' }, folder: '/w' },
    ])
  })

  it('says that it is gone, unless it was closed', async () => {
    const { server, streams } = await startServer()
    const [lost, left] = [listener(), listener()]
    await connectToOpenCode(server, lost)
    const connection = await connectToOpenCode(server, left)
    connection.close()
    for (const stream of streams) stream.end()
    await vi.waitFor(() => expect(lost.closed).toHaveBeenCalledOnce())
    expect(left.closed).not.toHaveBeenCalled()
  })

  it('goes on where what happened could not be taken in', async () => {
    const { server, streams } = await startServer()
    const said = vi.spyOn(console, 'error').mockImplementation(() => {})
    const heard = listener()
    heard.happened.mockImplementationOnce(() => {
      throw new Error('a mistake')
    })
    const connection = await connectToOpenCode(server, heard)
    ends.push(() => connection.close())
    await vi.waitFor(() => expect(said).toHaveBeenCalledOnce())
    streams[0]!.write(event('evt_1', 'hi'))
    await vi.waitFor(() => expect(heard.happened).toHaveBeenCalledTimes(2))
    expect(heard.closed).not.toHaveBeenCalled()
  })

  it('is none where the server is gone, or takes no such password', async () => {
    const { server } = await startServer()
    const refused = connectToOpenCode({ ...server, password: 'other' }, listener())
    await expect(refused).rejects.toMatchObject({ status: 401 })
    await expect(
      connectToOpenCode({ url: 'http://127.0.0.1:1', password: '' }, listener()),
    ).rejects.toThrow('fetch failed')
  })
})
