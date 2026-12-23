import { messages } from '../../../src/shared/i18n/messages'

/**
 * How the failure of a call crosses the connection, as between the computers
 * (see the desktop's `src/pty-host/rpc-errors.ts`): birpc answers a call that
 * threw with the error in the reply's `e`, which JSON would make `{}`, so the
 * error goes as its message, and the caller gets an Error with it again.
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

/** birpc's `deserialize`: a reply's error as an Error. */
export function deserializeRpcMessage(message: unknown): unknown {
  if (!isReply(message) || !message.e) return message
  const text =
    typeof message.e === 'string' ? message.e : (message.e as { message?: unknown }).message
  return {
    ...message,
    e: new Error(typeof text === 'string' && text !== '' ? text : messages().phone.noReason),
  }
}
