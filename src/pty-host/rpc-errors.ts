/**
 * How the failure of a remote call crosses the socket between Hoot and the
 * pty host daemon. birpc answers a call that threw with the error in the
 * reply's `e`, and the socket carries JSON, in which an Error is `{}`: its
 * message is not an enumerable property of its own, so the caller learned
 * nothing of what went wrong. The error goes as its message instead, and the
 * caller gets an Error with that message again.
 */

/** birpc's reply to a call, with what the call threw, if anything, in `e`. */
interface RpcReply {
  t: 's'
  e?: unknown
}

function isReply(message: unknown): message is RpcReply {
  return typeof message === 'object' && message !== null && (message as { t?: unknown }).t === 's'
}

/** birpc's `serialize`: a reply's error as its message. */
export function serializeRpcMessage(message: unknown): unknown {
  if (!isReply(message) || !(message.e instanceof Error)) return message
  return { ...message, e: { message: message.e.message } }
}

/**
 * birpc's `deserialize`: a reply's error as an Error. birpc rejects a call
 * only with an error that is truthy, so others are left as they are.
 */
export function deserializeRpcMessage(message: unknown): unknown {
  if (!isReply(message) || !message.e) return message
  return { ...message, e: errorOf(message.e) }
}

function errorOf(value: unknown): Error {
  if (typeof value === 'string') return new Error(value)
  const text = (value as { message?: unknown }).message
  // As from a daemon of Hoot 0.1.0-alpha.49, which sent `{}`.
  if (typeof text !== 'string' || text === '') {
    return new Error('The terminal host did not say what went wrong.')
  }
  return new Error(text)
}
