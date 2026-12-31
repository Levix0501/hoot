import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import http from 'node:http'
import path from 'node:path'
import { CHAT_BRIDGE_HEADER, SESSION_HEADER } from '../../shared/hoot-cli'
import type { ChatViews } from '../session/chat-views'
import { answerChatViewRequest, NOT_OPEN, type ChatViewReply } from './chat-view-endpoint'

/** The most a request may send: as much as hoot's server takes. */
const MAX_BODY_BYTES = 8 * 1024 * 1024

/** The file in Hoot's user data that names the chat bridge for the plugin Hoot gives Claude Code. */
export function chatBridgeFilePath(userData: string): string {
  return path.join(userData, 'chat-view-bridge.json')
}

/** Where the plugin finds Hoot's chat bridge: the loopback address and the token to send with each request. */
export interface ChatBridgeAddress {
  url: string
  token: string
}

export interface ChatBridgeOptions {
  /** The file the address is written to, for the plugin of each session Hoot starts. */
  file: string
  /**
   * Settles once Hoot has taken in the sessions its background pty host
   * kept: until then, a session that runs there would seem unknown, so
   * requests wait for it.
   */
  ready?: Promise<unknown>
  /** Whether this Hoot runs a session with this id, whatever its project. */
  hasSession(sessionId: string): boolean
  /** The chat views of the sessions. */
  chatViews: Pick<ChatViews, 'next' | 'report' | 'ask'>
}

/** What the bridge answers with a status it chose, as hoot's server answers failures. */
function failure(status: number, message: string): ChatViewReply {
  return { status, answer: { ok: false, message } }
}

class RequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

/** Reads a request's body as JSON. */
async function readJson(request: http.IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) throw new RequestError(413, 'The request is too large.')
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new RequestError(400, 'The request is not JSON.')
  }
}

/**
 * Hoot's chat view over a loopback address, for the plugin Hoot gives Claude
 * Code on Windows: Claude Code's mods reach a host over no named pipe, which
 * they refuse as a network location, but over an http address they do. It
 * listens on 127.0.0.1 on a port the system picks, answers only the chat
 * view's routes, and only to requests that carry the token it writes in
 * `file`, beside the address. It writes that file again as it starts, so
 * that a session that outlives a Hoot (see the pty host) finds the new one.
 */
export class ChatBridge {
  private readonly server = http.createServer(
    (request, response) => void this.respond(request, response),
  )
  /** The token requests must carry; empty before `start`. */
  private token = ''
  /** Settles once the bridge listens and wrote its address, or could not. */
  private listening: Promise<void> | null = null

  constructor(private readonly options: ChatBridgeOptions) {}

  /** Starts listening; rejects when it cannot. */
  start(): Promise<void> {
    this.listening ??= this.listen()
    return this.listening
  }

  private async listen(): Promise<void> {
    this.token = crypto.randomBytes(32).toString('hex')
    await new Promise<void>((resolve, reject) => {
      this.server.once('error', reject)
      this.server.listen(0, '127.0.0.1', () => {
        this.server.off('error', reject)
        resolve()
      })
    })
    try {
      const address = this.server.address()
      if (address === null || typeof address === 'string') {
        throw new Error('The chat bridge does not listen on a port.')
      }
      const url = `http://127.0.0.1:${address.port}`
      await fs.mkdir(path.dirname(this.options.file), { recursive: true, mode: 0o700 })
      await fs.writeFile(
        this.options.file,
        JSON.stringify({ url, token: this.token } satisfies ChatBridgeAddress),
        { mode: 0o600 },
      )
    } catch (error) {
      await this.closeServer()
      throw error
    }
  }

  private async closeServer(): Promise<void> {
    if (!this.server.listening) return
    const closed = new Promise<void>((resolve) => this.server.close(() => resolve()))
    this.server.closeAllConnections()
    await closed
  }

  /** Stops listening, once it has started to, and removes the file that named it. */
  async stop(): Promise<void> {
    if (this.listening === null) return
    await this.listening.catch(() => {})
    if (!this.server.listening) return
    await this.closeServer()
    await fs.rm(this.options.file, { force: true }).catch(() => {})
  }

  /** Whether the request carries the token of this bridge. */
  private authorized(request: http.IncomingMessage): boolean {
    const given = request.headers[CHAT_BRIDGE_HEADER]
    if (typeof given !== 'string' || this.token === '') return false
    const expected = Buffer.from(this.token)
    const actual = Buffer.from(given)
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected)
  }

  private async respond(request: http.IncomingMessage, response: http.ServerResponse) {
    const closed = new AbortController()
    response.on('close', () => closed.abort())
    let reply: ChatViewReply
    try {
      reply = await this.handle(request, closed.signal)
    } catch (error) {
      reply =
        error instanceof RequestError
          ? failure(error.status, error.message)
          : failure(500, error instanceof Error ? error.message : String(error))
    }
    const body = JSON.stringify(reply.answer)
    response.writeHead(reply.status, {
      'content-type': 'application/json; charset=utf-8',
      'content-length': Buffer.byteLength(body),
    })
    response.end(body)
  }

  private async handle(request: http.IncomingMessage, closed: AbortSignal): Promise<ChatViewReply> {
    const { pathname } = new URL(request.url ?? '/', 'http://hoot')
    if (request.method !== 'POST' || !pathname.startsWith('/chat-view/')) {
      return failure(404, 'Hoot does not know this request.')
    }
    if (!this.authorized(request))
      return failure(401, "The request does not carry this Hoot's token.")
    await this.options.ready?.catch(() => {})
    const sessionId = request.headers[SESSION_HEADER]
    if (typeof sessionId !== 'string' || sessionId === '') {
      return failure(400, 'The request does not say which session it comes from.')
    }
    if (!this.options.hasSession(sessionId)) return failure(404, NOT_OPEN)
    return answerChatViewRequest(
      this.options.chatViews,
      sessionId,
      pathname,
      await readJson(request),
      closed,
    )
  }
}
