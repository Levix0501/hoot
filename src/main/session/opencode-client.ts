import { fieldsOf, textOf, type Fields } from '../../shared/conversation-parts'
import { openCodeAuthorization, type OpenCodeServer } from '../providers/opencode-config'
import type { OpenCodeEvent } from './opencode-messages'

/** What a connection is told by a server of OpenCode's. */
export interface OpenCodeListener {
  /** What happened, in any of its conversations: all that came at once, the first first. */
  happened(events: OpenCodeEvent[]): void
  /** The connection is gone, by the server's doing. */
  closed(): void
}

/** A connection to a server of OpenCode's, which tells it what happens there. */
export interface OpenCodeConnection {
  /** Has the server do something, or tell something; fails with an `OpenCodeError` where it does not. */
  request(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: object): Promise<Fields>
  close(): void
}

/** The server's word for why it did not do something, with the status it answered with. */
export class OpenCodeError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}

/** How long the server may take to answer, or to be connected to. */
const ANSWER_MS = 15_000
/** How long it may take to begin a command, which can run programs first to write its message. */
const COMMAND_MS = 5 * 60_000

/** What `text` holds, if it is an object. */
function parsed(text: string): Fields {
  try {
    return fieldsOf(JSON.parse(text))
  } catch {
    return {}
  }
}

/** Reads what a server sends as it happens, one event a line, until the end, which comes as `null`. */
function eventReader(body: ReadableStream<Uint8Array>): () => Promise<OpenCodeEvent[] | null> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let begun = ''
  return async () => {
    const { done, value } = await reader.read()
    if (done) return null
    const lines = decoder.decode(value, { stream: true }).split('\n')
    lines[0] = begun + lines[0]
    begun = lines.pop()!
    return lines
      .filter((line) => line.startsWith('data:'))
      .map((line) => {
        const { id, type, created, data, location } = parsed(line.slice('data:'.length))
        return {
          id: textOf(id),
          type: textOf(type),
          created: Number(created) || 0,
          data: fieldsOf(data),
          folder: textOf(fieldsOf(location).directory),
        }
      })
  }
}

/**
 * Connects to a server of OpenCode's, a client beside the terminals of its
 * sessions: `listener` is told all that happens from then on.
 */
export async function connectToOpenCode(
  server: OpenCodeServer,
  listener: OpenCodeListener,
): Promise<OpenCodeConnection> {
  const authorization = openCodeAuthorization(server)
  const ended = new AbortController()
  const tooLong = setTimeout(() => ended.abort(), ANSWER_MS)
  let next: () => Promise<OpenCodeEvent[] | null>
  let first: OpenCodeEvent[] | null = []
  try {
    const stream = await fetch(new URL('/api/event', server.url), {
      headers: { authorization },
      signal: ended.signal,
    })
    if (!stream.ok || stream.body === null) {
      throw new OpenCodeError('OpenCode tells no events', stream.status)
    }
    next = eventReader(stream.body)
    // It says first that it is connected, and tells of all that happens after that.
    while (first?.length === 0) first = await next()
  } finally {
    clearTimeout(tooLong)
  }

  /** What the listener makes of it is no reason to lose the connection. */
  const tell = (events: OpenCodeEvent[]) => {
    try {
      listener.happened(events)
    } catch (error) {
      console.error('Could not take in what happened in OpenCode:', error)
    }
  }
  const follow = async () => {
    try {
      for (let events = first; events !== null; events = await next()) {
        if (ended.signal.aborted) return
        if (events.length > 0) tell(events)
      }
    } catch (error) {
      if (!ended.signal.aborted) console.error('Lost the connection to OpenCode:', error)
    }
    if (!ended.signal.aborted) listener.closed()
  }
  void follow()

  return {
    async request(method, path, body) {
      const answer = await fetch(new URL(path, server.url), {
        method,
        headers: { authorization, ...(body && { 'content-type': 'application/json' }) },
        ...(body && { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(path.endsWith('/command') ? COMMAND_MS : ANSWER_MS),
      })
      const given = parsed(await answer.text())
      if (answer.ok) return given
      throw new OpenCodeError(`${method} ${path}: ${textOf(given.message)}`, answer.status)
    },
    close: () => ended.abort(),
  }
}
