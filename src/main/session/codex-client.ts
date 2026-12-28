import { realpath } from 'node:fs/promises'
import { connect } from 'node:net'
import { WebSocket } from 'ws'
import { fieldsOf, textOf, type Fields } from '../../shared/conversation-parts'

/** A request of the server's, by the id it gave it. */
export type RequestId = number | string

/** What a connection is told by the app server of a Codex. */
export interface CodexListener {
  /** Something happened. */
  notified(method: string, params: Fields): void
  /**
   * The server asks something of its clients, all of which hear of it: the
   * first answer counts, so that one that has none says nothing.
   */
  asked(id: RequestId, method: string, params: Fields): void
  /** The connection is gone, by the server's doing. */
  closed(): void
}

/** A connection to the app server of a Codex. */
export interface CodexConnection {
  /** Has the server do something; fails with a `CodexError` where it does not. */
  request(method: string, params: unknown): Promise<Fields>
  /** Answers a request of the server's. */
  reply(id: RequestId, result: unknown): void
  close(): void
}

/** The server's word for why it did not do something. */
export class CodexError extends Error {}

/** How long the server may take to answer, or to be connected to. */
const ANSWER_MS = 15_000

/** What happens far more often than anything else, and no chat view makes something of. */
const UNHEARD = [
  'account/rateLimits/updated',
  'item/commandExecution/outputDelta',
  'item/commandExecution/terminalInteraction',
  'item/fileChange/outputDelta',
  'item/fileChange/patchUpdated',
  'item/mcpToolCall/progress',
  'item/reasoning/summaryPartAdded',
  'item/reasoning/summaryTextDelta',
  'item/reasoning/textDelta',
  'thread/tokenUsage/updated',
  'turn/diff/updated',
]

/** Connects to a WebSocket server that listens on a socket of this computer. */
async function open(socket: string): Promise<WebSocket> {
  // The socket a Codex listens on is a link to one whose path is never too long to connect to.
  const path = await realpath(socket)
  const connection = new WebSocket('ws://localhost/', {
    createConnection: () => connect(path),
    handshakeTimeout: ANSWER_MS,
    perMessageDeflate: false,
  })
  return new Promise((resolve, reject) => {
    connection.once('open', () => {
      connection.off('error', reject)
      resolve(connection)
    })
    connection.once('error', reject)
  })
}

/**
 * Connects to the app server that listens on `socket`, a client beside the
 * terminal of its session. `version` is Hoot's.
 */
export async function connectToCodex(
  socket: string,
  listener: CodexListener,
  version: string,
): Promise<CodexConnection> {
  const connection = await open(socket)
  const waiting = new Map<unknown, (answer: Fields) => void>()
  let lastId = 0
  let closed = false

  const send = (message: object) => {
    if (connection.readyState === WebSocket.OPEN) connection.send(JSON.stringify(message))
  }
  const client: CodexConnection = {
    request(method, params) {
      lastId += 1
      const id = lastId
      return new Promise((resolve, reject) => {
        const answered = ({ result, error }: Fields) => {
          clearTimeout(timer)
          waiting.delete(id)
          const { message } = fieldsOf(error)
          if (error === undefined) resolve(fieldsOf(result))
          else reject(new CodexError(`${method}: ${textOf(message)}`))
        }
        const timer = setTimeout(() => answered({ error: { message: 'no answer' } }), ANSWER_MS)
        waiting.set(id, answered)
        send({ id, method, params })
      })
    },
    reply: (id, result) => send({ id, result }),
    close() {
      closed = true
      connection.close()
    },
  }

  // One that fails is closed, too.
  connection.on('error', () => {})
  connection.on('close', () => {
    for (const answered of waiting.values()) answered({ error: { message: 'disconnected' } })
    if (!closed) listener.closed()
  })
  connection.on('message', (data) => {
    if (closed) return
    const message = fieldsOf(JSON.parse(String(data)))
    const { id, method } = message
    if (typeof method !== 'string') waiting.get(id)?.(message)
    else if (id === undefined) listener.notified(method, fieldsOf(message.params))
    else listener.asked(id as RequestId, method, fieldsOf(message.params))
  })

  try {
    await client.request('initialize', {
      clientInfo: { name: 'hoot', title: 'Hoot', version },
      capabilities: {
        experimentalApi: true,
        // What is asked in a chat view, a person answers.
        requiredHumanApproval: true,
        optOutNotificationMethods: UNHEARD,
      },
    })
  } catch (error) {
    client.close()
    throw error
  }
  send({ method: 'initialized' })
  return client
}
