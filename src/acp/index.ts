// The program that runs in the terminal of a session whose agent connects
// over the Agent Client Protocol: it starts the agent, talks to it by that
// protocol, and shows what is said and done (see `Terminal`), as Hoot's chat
// view does (see `ChatLink`). To Hoot such a session is one like any other:
// the program reports what the agent does and what the conversation is called
// by the terminal, as other agents do, and ends with it. The user's own
// Node.js runs it, as it runs the agent.
import { HootClient } from '../cli/client'
import type { AcpSession } from '../shared/acp-session'
import { antigravityAskCard, antigravityItems } from '../shared/antigravity-conversation'
import { deepSeekAskCard, deepSeekItems } from '../shared/deepseek-conversation'
import { grokAskCard, grokItems } from '../shared/grok-conversation'
import { HOOT_ENV } from '../shared/hoot-cli'
import { AntigravitySession } from './antigravity'
import { ChatLink } from './chat-link'
import { Conversation } from './conversation'
import { DeepSeekSession } from './deepseek'
import { GrokSession } from './grok'
import { Terminal } from './terminal'

// What the protocol's library cannot make out, it would write into the terminal.
console.error = () => {}
console.warn = () => {}

const given = JSON.parse(process.argv[2]!) as AcpSession
const tool = given.tool ?? 'deepseek'
const { env } = process
const socket = env[HOOT_ENV.socket]
const sessionId = env[HOOT_ENV.sessionId]
const hoot =
  socket === undefined || sessionId === undefined
    ? null
    : new HootClient(socket, sessionId, env[HOOT_ENV.daemonSocket])

const conversation = new Conversation()

/** What the terminal was told last. */
const told = { state: '', title: '' }

/** Tells the terminal what the agent does, and what the conversation is called. */
function report(): void {
  const { asks, turn, went, isOpen } = conversation
  if (!isOpen) return
  const state = asks.length > 0 ? 'blocked' : turn === null ? went : 'working'
  if (state !== told.state) process.stdout.write(`\x1b]7501;state=${state}\x1b\\`)
  // oxlint-disable-next-line no-control-regex
  const title = conversation.title.replace(/[\x00-\x1f\x7f-\x9f]+/g, ' ').trim()
  if (title !== told.title) process.stdout.write(`\x1b]2;${title}\x1b\\`)
  Object.assign(told, { state, title })
}

const onSent = (conversationId: string) => {
  const event = { event: 'UserPromptSubmit', subagent: false, turn: null } as const
  void hoot
    ?.reportHookEvent({ ...event, startedAt: Date.now(), conversationId, folder: process.cwd() })
    .catch(() => {})
}

const session =
  tool === 'antigravity'
    ? new AntigravitySession(given, conversation, onSent, (conversationId, model) => {
        const event = { event: 'ModelSelected', subagent: false, turn: null } as const
        void hoot
          ?.reportHookEvent({
            ...event,
            startedAt: Date.now(),
            conversationId,
            provider: 'google-account',
            model,
          })
          .catch(() => {})
      })
    : tool === 'grok'
      ? new GrokSession(given, conversation, onSent, (conversationId, model) => {
          const event = { event: 'ModelSelected', subagent: false, turn: null } as const
          void hoot
            ?.reportHookEvent({
              ...event,
              startedAt: Date.now(),
              conversationId,
              provider: given.reportedAs ?? 'grok-account',
              model,
            })
            .catch(() => {})
        })
      : new DeepSeekSession(
          given,
          conversation,
          onSent,
          (conversationId, { provider: name, id: model }) => {
            const provider = name === given.provider ? (given.reportedAs ?? name) : name
            const event = { event: 'ModelSelected', subagent: false, turn: null } as const
            void hoot
              ?.reportHookEvent({
                ...event,
                startedAt: Date.now(),
                conversationId,
                provider,
                model,
              })
              .catch(() => {})
          },
        )

const reader =
  tool === 'antigravity'
    ? { items: antigravityItems, askCard: antigravityAskCard }
    : tool === 'grok'
      ? { items: grokItems, askCard: grokAskCard }
      : { items: deepSeekItems, askCard: deepSeekAskCard }

const terminal = new Terminal(conversation, session, given.words, process, reader)
conversation.onChange(report)
if (hoot !== null) new ChatLink(hoot, conversation, session, terminal, tool).start()

/** Why the session could not begin; empty where it did. */
let failure = ''
for (const signal of ['SIGHUP', 'SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => session.quit())
}
// The terminal is gone, as when its window is closed on Windows.
process.stdin.on('end', () => session.quit())
process.stdout.on('error', () => {})

session.open().catch((error: unknown) => {
  failure = error instanceof Error ? error.message : String(error)
  session.quit()
})
const { code, errors } = await session.ended
const isWell = code === 0 && failure === ''
terminal.end(isWell ? '' : [failure, errors].filter(Boolean).join('\n'))
process.exit(isWell ? 0 : code || 1)
