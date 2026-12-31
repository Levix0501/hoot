// What Hoot answers the plugins of the sessions' chat views, whether they
// reach Hoot over hoot's socket or, on Windows, over the loopback chat bridge
// (see `ChatBridge`).
import {
  chatViewAskRequest,
  chatViewNextRequest,
  chatViewReport,
  type ChatViews,
} from '../session/chat-views'

/** What Hoot says to a session Hoot does not run. */
export const NOT_OPEN =
  'This session is not open in Hoot: it has been closed, or Hoot has started again since.'

/** What Hoot answers a request of a session's chat plugin: the status and the JSON body. */
export interface ChatViewReply {
  status: number
  answer: { ok: true; [key: string]: unknown } | { ok: false; message: string }
}

const UNKNOWN = 'Hoot does not know this request.'

function failure(status: number, message: string): ChatViewReply {
  return { status, answer: { ok: false, message } }
}

/**
 * Answers what the plugin of a session's chat view, and the hook that asks
 * the user, tell and ask (see `ChatViews`), for a request at `pathname` with
 * `body`; `chatViews` is absent where Hoot has none.
 */
export async function answerChatViewRequest(
  chatViews: Pick<ChatViews, 'next' | 'report' | 'ask'> | undefined,
  sessionId: string,
  pathname: string,
  body: unknown,
  closed: AbortSignal,
): Promise<ChatViewReply> {
  if (chatViews === undefined) return failure(404, UNKNOWN)
  switch (pathname) {
    case '/chat-view/next': {
      const parsed = chatViewNextRequest.safeParse(body)
      if (!parsed.success) return failure(400, 'Invalid request.')
      const next = await chatViews.next(sessionId, parsed.data, closed)
      return { status: 200, answer: { ok: true, ...next } }
    }
    case '/chat-view/events': {
      const parsed = chatViewReport.safeParse(body)
      if (!parsed.success) return failure(400, 'Invalid events.')
      const isTaken = await chatViews.report(sessionId, parsed.data)
      if (!isTaken) return failure(409, 'Not connected.')
      return { status: 200, answer: { ok: true } }
    }
    case '/chat-view/asks': {
      const parsed = chatViewAskRequest.safeParse(body)
      if (!parsed.success) return failure(400, 'Invalid request.')
      const decision = await chatViews.ask(sessionId, parsed.data, closed)
      return { status: 200, answer: { ok: true, decision } }
    }
    default:
      return failure(404, UNKNOWN)
  }
}
