import type { Socket } from 'node:net'
import { StringDecoder } from 'node:string_decoder'
import { messages } from '../../shared/i18n/messages'

/**
 * Newline-delimited JSON over a connection to another computer, which may
 * send anything: a line longer than `maxLength` characters, or one that is
 * not JSON, ends the connection. `maxLength` may be a function, for a
 * connection that takes longer lines once the other computer is known.
 */
export function readLines(
  socket: Socket,
  maxLength: number | (() => number),
  onMessage: (message: unknown) => void,
): () => void {
  const limit = typeof maxLength === 'number' ? () => maxLength : maxLength
  const decoder = new StringDecoder('utf8')
  let buffer = ''
  const onData = (chunk: Buffer | string) => {
    buffer += typeof chunk === 'string' ? chunk : decoder.write(chunk)
    let newline = buffer.indexOf('\n')
    while (newline !== -1) {
      const line = buffer.slice(0, newline)
      buffer = buffer.slice(newline + 1)
      if (line.trim() !== '') {
        let message: unknown
        try {
          message = JSON.parse(line)
        } catch {
          socket.destroy()
          return
        }
        onMessage(message)
        if (socket.destroyed) return
      }
      newline = buffer.indexOf('\n')
    }
    if (buffer.length > limit()) socket.destroy()
  }
  socket.on('data', onData)
  return () => socket.off('data', onData)
}

/**
 * How much may wait to be sent on a connection before its other end is
 * taken for stuck: more than the longest line (see `MAX_SESSION_LINE`).
 */
const MAX_UNSENT = 128 * 1024 * 1024

/**
 * Writes one JSON line, unless the connection is closed; ends the
 * connection instead when the other end has left too much unread.
 */
export function writeLine(socket: Socket, message: unknown): void {
  if (socket.destroyed || !socket.writable) return
  if (socket.writableLength > MAX_UNSENT) {
    socket.destroy()
    return
  }
  socket.write(`${JSON.stringify(message)}\n`)
}

/**
 * The messages of a connection one at a time, as an exchange of a few
 * steps reads them: `next` gives the next message, or fails once the
 * connection closes or nothing came in time.
 */
export function messageQueue(socket: Socket, maxLength: number) {
  const queued: unknown[] = []
  let waiting: { resolve(message: unknown): void; reject(error: Error): void } | null = null
  let closed = false
  const stop = readLines(socket, maxLength, (message) => {
    if (waiting) {
      const { resolve } = waiting
      waiting = null
      resolve(message)
    } else {
      queued.push(message)
    }
  })
  socket.once('close', () => {
    closed = true
    if (waiting) {
      const { reject } = waiting
      waiting = null
      reject(new Error(messages().computers.connectionClosed))
    }
  })
  return {
    next(timeoutMs: number): Promise<unknown> {
      if (queued.length > 0) return Promise.resolve(queued.shift())
      if (closed) return Promise.reject(new Error(messages().computers.connectionClosed))
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          waiting = null
          reject(new Error(messages().computers.noAnswerInTime))
        }, timeoutMs)
        waiting = {
          resolve: (message) => {
            clearTimeout(timer)
            resolve(message)
          },
          reject: (error) => {
            clearTimeout(timer)
            reject(error)
          },
        }
      })
    },
    /** Stops reading, so that another reader can take the connection's next lines. */
    stop,
  }
}
