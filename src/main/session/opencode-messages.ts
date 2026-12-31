import { fieldsOf, listOf, textOf, type Fields } from '../../shared/conversation-parts'

/** Something that happened, as OpenCode's server tells it. */
export interface OpenCodeEvent {
  id: string
  type: string
  /** When it happened, in milliseconds since the Unix epoch. */
  created: number
  data: Fields
  /** The folder it happened for; empty where it does not say. */
  folder: string
}

/** A conversation of OpenCode's, as its server has it. */
export interface OpenCodeConversation {
  /** Its messages, the first first (see `lightMessage`). */
  messages: readonly Fields[]
  /** What was sent and the agent has yet to read, the first first. */
  inbox: readonly Fields[]
  /** The message from which on the user took it back, until they go on from there, or undo that. */
  revertedFrom: string | null
}

/** What a tool gave back, without what is in its files, which can be large. */
function lightContent(content: unknown): Fields[] {
  return listOf(content).flatMap(({ uri: _uri, ...part }) =>
    part.type === 'text' || part.type === 'file' ? [part] : [],
  )
}

/** A message without what is in its files; a chat view asks for the pictures it shows (see `OpenCodeChats`). */
export function lightMessage(message: Fields): Fields {
  const { files, content } = message
  return {
    ...message,
    ...(files !== undefined && { files: listOf(files).map(({ data: _data, ...file }) => file) }),
    ...(message.type === 'assistant' && {
      content: listOf(content).map((part) => {
        const state = fieldsOf(part.state)
        if (state.content === undefined) return part
        return { ...part, state: { ...state, content: lightContent(state.content) } }
      }),
    }),
  }
}

/**
 * The messages a conversation shows: those before the one from which on the
 * user took it back, so none where that is further back than what was read.
 */
export function shownMessages({ messages, revertedFrom }: OpenCodeConversation): readonly Fields[] {
  if (revertedFrom === null) return messages
  const from = messages.findIndex(({ id }) => id === revertedFrom)
  return messages.slice(0, Math.max(0, from))
}

/**
 * What waits for the agent to read it: not what was sent since the message
 * from which on the user took the conversation back, which goes with that.
 */
export function shownInbox({
  messages,
  inbox,
  revertedFrom,
}: OpenCodeConversation): readonly Fields[] {
  const since = fieldsOf(messages.find(({ id }) => id === revertedFrom)?.time).created
  if (typeof since !== 'number') return inbox
  return inbox.filter(({ time }) => Number(fieldsOf(time).created) < since)
}

/** A step of the agent's that is over, by `error` where nothing else is known to have ended it. */
function endedStep(message: Fields, at: number, error: unknown): Fields {
  const time = fieldsOf(message.time)
  if (time.completed !== undefined && message.retry === undefined) return message
  return {
    ...message,
    retry: undefined,
    ...(time.completed === undefined && {
      time: { ...time, completed: at },
      error: message.error ?? error,
    }),
  }
}

function isStep({ type }: Fields): boolean {
  return type === 'assistant'
}

function isSummary({ type }: Fields): boolean {
  return type === 'compaction'
}

/** Whether OpenCode is writing what came before down in short, to go on from. */
export function isCompacting({ messages }: OpenCodeConversation): boolean {
  const last = messages.at(-1)
  return last !== undefined && isSummary(last) && last.status === 'running'
}

/** What a tool was given, once that was written to its end. */
function givenTo({ input }: Fields): unknown {
  return typeof input === 'string' ? {} : input
}

/** What is said of a step that the user stopped. */
const INTERRUPTED = { type: 'aborted', message: 'Step interrupted' }

/** `items` with the last one that `is` so changed, or as they are where there is none. */
function withLast(
  items: readonly Fields[],
  is: (item: Fields) => boolean,
  to: (item: Fields) => Fields,
): readonly Fields[] {
  const at = items.findLastIndex(is)
  return at === -1 ? items : items.with(at, to(items[at]!))
}

/**
 * A conversation once something happened in it, as OpenCode's server itself
 * keeps it then. What it has already is not put in it twice: the server can
 * tell of it after it was read. What no chat view shows is left out.
 */
export function withOpenCodeEvent(
  before: OpenCodeConversation,
  { id, type, created, data }: OpenCodeEvent,
): OpenCodeConversation {
  const { messages, inbox } = before
  const has = (messageId: unknown) => messages.some((message) => message.id === messageId)
  const withMessages = (after: readonly Fields[]) =>
    after === messages ? before : { ...before, messages: after }
  const put = (message: Fields, after = messages) =>
    withMessages(has(message.id) ? after : [...after, { time: { created }, ...message }])
  // The server names a message after what made it.
  const own = id.replace(/^evt_/, 'msg_')
  const step = (to: (message: Fields) => Fields) =>
    withMessages(withLast(messages, (message) => message.id === data.assistantMessageID, to))
  const parts = (to: (content: Fields[]) => readonly Fields[]) =>
    step((message) => ({ ...message, content: to(listOf(message.content)) }))
  /** Changes the state of a call, with the time of that, if it is one that is kept. */
  const call = (to: (state: Fields) => Fields, time?: 'ran' | 'completed') =>
    parts((content) =>
      withLast(
        content,
        (part) => part.type === 'tool' && part.id === data.id,
        (part) => ({
          ...part,
          state: to(fieldsOf(part.state)),
          ...(time !== undefined && { time: { ...fieldsOf(part.time), [time]: created } }),
        }),
      ),
    )
  const turnEnded = (outcome: string, error?: unknown) => {
    const settle = (message: Fields) => endedStep(message, created, error ?? INTERRUPTED)
    return put({ id: own, type: 'idle', outcome, error }, withLast(messages, isStep, settle))
  }
  const summed = (more: Fields) => {
    const last = fieldsOf(messages.findLast(isSummary))
    if (last.status === 'running') {
      return withMessages(withLast(messages, isSummary, (message) => ({ ...message, ...more })))
    }
    // Its end does not say which it is of.
    const isTold = last.status === more.status && last.summary === more.summary
    return isTold ? before : put({ id: data.inputID ?? own, type: 'compaction', ...more })
  }

  switch (type) {
    case 'session.inbox.enqueued': {
      const { inboxID } = data
      if (has(inboxID) || inbox.some((item) => item.id === inboxID)) return before
      const item = { id: inboxID, time: { created }, ...fieldsOf(data.item) }
      return { ...before, inbox: [...inbox, item] }
    }
    case 'session.inbox.cancelled':
      return { ...before, inbox: inbox.filter((item) => item.id !== data.inboxID) }
    case 'session.inbox.delivered': {
      const item = fieldsOf(inbox.find((each) => each.id === data.inboxID))
      const read = item.type === 'user' || item.type === 'synthetic'
      const { messages: after } = read
        ? put(lightMessage({ ...fieldsOf(item.payload), id: item.id, type: item.type }))
        : before
      return { ...before, messages: after, inbox: inbox.filter((each) => each !== item) }
    }
    case 'session.revert.staged':
      return { ...before, revertedFrom: textOf(fieldsOf(data.revert).messageID) || null }
    case 'session.revert.cleared':
      return { ...before, revertedFrom: null }
    case 'session.revert.committed': {
      const { to } = data
      const from = messages.findIndex((message) => message.id === to)
      const after = from === -1 ? messages : messages.slice(0, from)
      const waiting = shownInbox({ ...before, revertedFrom: textOf(to) })
      return { messages: after, inbox: waiting, revertedFrom: null }
    }

    case 'session.agent.selected': {
      const { agent, previous } = data
      return put({ id: own, type: 'agent-switched', agent, previous })
    }
    case 'session.model.selected': {
      const { model, previous } = data
      return put({ id: own, type: 'model-switched', model, previous })
    }
    case 'session.moved':
      return put({ id: own, type: 'location-switched', location: data.location })
    case 'session.synthetic': {
      const { text, description, metadata } = data
      return put({ id: own, type: 'synthetic', text, description, metadata })
    }
    case 'session.skill.activated':
      return put({ id: own, type: 'skill', name: data.name })
    case 'session.shell.started': {
      const { id: shellID, command } = fieldsOf(data.shell)
      return put({ id: own, type: 'shell', shellID, command })
    }
    case 'session.shell.ended': {
      const { id: shellID } = fieldsOf(data.shell)
      const isIt = (message: Fields) => message.type === 'shell' && message.shellID === shellID
      const { output } = data
      return withMessages(withLast(messages, isIt, (message) => ({ ...message, output })))
    }

    case 'session.compaction.started':
      return has(data.inputID) ? before : summed({ status: 'running' })
    case 'session.compaction.ended':
      return summed({ status: 'completed', summary: data.text })
    case 'session.compaction.failed':
      return summed({ status: 'failed', error: data.error })

    case 'session.execution.succeeded':
      return turnEnded('succeeded')
    case 'session.execution.failed':
      return turnEnded('failed', data.error)
    case 'session.execution.interrupted':
      // One that ends with the server is gone on with by the next.
      return data.reason === 'shutdown' ? before : turnEnded('interrupted')

    case 'session.step.started': {
      const { assistantMessageID, agent } = data
      const begun = { agent, retry: undefined, error: undefined, time: { created } }
      if (has(assistantMessageID)) return step((message) => ({ ...message, ...begun }))
      const settle = (message: Fields) => endedStep(message, created, undefined)
      return put(
        { id: assistantMessageID, type: 'assistant', content: [], ...begun },
        withLast(messages, isStep, settle),
      )
    }
    case 'session.step.ended':
      return step((message) => ({
        ...message,
        time: { ...fieldsOf(message.time), completed: created },
      }))
    case 'session.step.failed':
      // Not one that is over already.
      return step((message) =>
        fieldsOf(message.time).completed === undefined
          ? endedStep(message, created, data.error)
          : message,
      )
    case 'session.retry.scheduled':
      return step((message) => ({ ...message, retry: { error: data.error } }))
    case 'session.message.content.updated':
      return withMessages(
        withLast(
          messages,
          (message) => message.id === data.messageID,
          (message) => lightMessage({ ...message, content: data.content }),
        ),
      )

    case 'session.text.started':
    case 'session.text.ended':
    case 'session.reasoning.started':
    case 'session.reasoning.ended':
      return parts((content) => {
        const [, kind, what] = type.split('.')
        const started = content.filter((part) => part.type === kind)[Number(data.ordinal)]
        if (started !== undefined && what === 'started') return content
        const part = {
          type: kind,
          text: textOf(data.text),
          ...(kind === 'reasoning' && {
            time:
              what === 'started' ? { created } : { ...fieldsOf(started?.time), completed: created },
          }),
        }
        return started === undefined
          ? [...content, part]
          : content.with(content.indexOf(started), part)
      })
    case 'session.tool.input.started':
      return parts((content) =>
        content.some((part) => part.type === 'tool' && part.id === data.id)
          ? content
          : [
              ...content,
              {
                type: 'tool',
                id: data.id,
                name: data.name,
                state: { status: 'streaming' },
                time: { created },
              },
            ],
      )
    case 'session.tool.called':
      return call(() => ({ status: 'running', input: data.input }), 'ran')
    case 'session.tool.progress':
      return call((state) =>
        state.status === 'running'
          ? { ...state, metadata: { ...fieldsOf(state.metadata), ...fieldsOf(data.metadata) } }
          : state,
      )
    case 'session.tool.success':
      return call(
        (state) => ({
          status: 'completed',
          input: givenTo(state),
          content: lightContent(data.content),
          metadata: data.metadata,
        }),
        'completed',
      )
    case 'session.tool.failed':
      return call(
        (state) => ({
          status: 'error',
          input: givenTo(state),
          error: data.error,
          content: lightContent(data.content),
          metadata: data.metadata,
        }),
        'completed',
      )
    default:
      return before
  }
}
