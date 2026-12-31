import { memo } from 'react'
import { useLasting } from '../lib/lasting'
import type { UiSession } from '../store/app-store'
import { awaitsChat, showsChat, useChatViews } from '../store/chat-view-store'
import { ChatView } from './chat-view/chat-view'
import { InfoBar } from './info-bar'
import { SessionEnded } from './session-ended'
import { TerminalView } from './terminal-view'

/** How long a chat that is about to show may take before the terminal, which may tell why, is in sight. */
const CHAT_COMES_MS = 3_000

/**
 * A session in its own place in the main area: its terminal, with the info bar
 * under it for one that can have a chat while it runs, or over both, where the
 * user picked that, the session as a chat (see `ChatView`), and once it ended,
 * why, with a button that resumes it or closes it (see `SessionEnded`). The
 * terminal, or the chat, takes the keyboard focus while the user is there
 * (`focused`). A session that is a chat from the first shows nothing until
 * that is there (see `awaitsChat`).
 */
export const SessionBody = memo(function SessionBody({
  session,
  focused,
}: {
  session: UiSession
  focused: boolean
}) {
  const chat = useChatViews((state) => showsChat(state, session.id))
  const awaited = useChatViews((state) => awaitsChat(state, session))
  const late = useLasting(awaited, CHAT_COMES_MS)
  const covered = chat || (awaited && !late)
  return (
    <div
      className="flex min-h-0 flex-1 flex-col"
      data-testid="session"
      data-session-id={session.id}
      data-status={session.status}
      data-tool={session.toolId}
    >
      <div className="relative flex min-h-0 flex-1 flex-col">
        <TerminalView
          key={session.id}
          sessionId={session.id}
          focused={focused && !covered}
          covered={covered}
        />
        {(session.toolId === 'claude' || session.chatView) && session.status !== 'exited' && (
          <InfoBar
            key={`info-bar:${session.id}`}
            sessionId={session.id}
            toolId={session.toolId}
            covered={covered}
          />
        )}
        {covered && !chat && <div className="absolute inset-0 z-10 bg-background" />}
        {chat && <ChatView key={`chat:${session.id}`} session={session} focused={focused} />}
      </div>
      <SessionEnded session={session} />
    </div>
  )
})
