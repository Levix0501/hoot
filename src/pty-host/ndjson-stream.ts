import type { Socket } from 'node:net'
import { StringDecoder } from 'node:string_decoder'

/**
 * Reads newline-delimited JSON messages from a Node socket, preserving UTF-8
 * sequences split across chunks. Malformed lines are passed to `onError` or
 * ignored so one bad line cannot crash the host.
 */
export function readNdjson(
  socket: Socket,
  onMessage: (message: unknown) => void,
  onError?: (error: Error) => void,
): () => void {
  const decoder = new StringDecoder('utf8')
  let buffer = ''

  const deliverLine = (line: string) => {
    const trimmed = line.trim()
    if (trimmed === '') return
    try {
      onMessage(JSON.parse(trimmed) as unknown)
    } catch (error) {
      onError?.(error instanceof Error ? error : new Error(String(error)))
    }
  }

  const onData = (chunk: Buffer | string) => {
    buffer += typeof chunk === 'string' ? chunk : decoder.write(chunk)
    let newline = buffer.indexOf('\n')
    while (newline !== -1) {
      const line = buffer.slice(0, newline)
      buffer = buffer.slice(newline + 1)
      deliverLine(line)
      newline = buffer.indexOf('\n')
    }
  }

  const onEnd = () => {
    buffer += decoder.end()
    if (buffer !== '') {
      const remaining = buffer
      buffer = ''
      deliverLine(remaining)
    }
  }

  socket.on('data', onData)
  socket.on('end', onEnd)
  return () => {
    socket.off('data', onData)
    socket.off('end', onEnd)
  }
}

/** Writes one JSON value followed by `\n` if the socket is still writable. */
export function writeNdjson(socket: Socket, message: unknown): void {
  if (socket.destroyed || !socket.writable) return
  try {
    socket.write(`${JSON.stringify(message)}\n`)
  } catch {
    // The peer disconnected mid-write.
  }
}
