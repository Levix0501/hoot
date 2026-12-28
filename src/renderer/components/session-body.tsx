import { memo } from 'react'
import type { UiSession } from '../store/app-store'
import { showsChat, useChatViews } from '../store/chat-view-store'
import { ChatView } from './chat-view/chat-view'
import { InfoBar } from './info-bar'
import { SessionEnded } from './session-ended'
import { TerminalView } from './terminal-view'

/**
 * A session in its own place in the main area: its terminal, or over it, where
 * the user picked that, the session as a chat (see `ChatView`), with the info
 * bar under it for one that can have a chat while it runs, and once it ended,
 * why, with a button that resumes it or closes it (see `SessionEnded`). The
 * terminal, or the chat, takes the keyboard focus while the user is there
 * (`focused`).
 */
export const SessionBody = memo(function SessionBody({
  session,
  focused,
}: {
  session: UiSession
  focused: boolean
}) {
  const chat = useChatViews((state) => showsChat(state, session.id))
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
          focused={focused && !chat}
          covered={chat}
        />
        {chat && <ChatView key={`chat:${session.id}`} session={session} focused={focused} />}
      </div>
      {(session.toolId === 'claude' || session.chatView) && session.status !== 'exited' && (
        <InfoBar key={`info-bar:${session.id}`} sessionId={session.id} toolId={session.toolId} />
      )}
      <SessionEnded session={session} />
    </div>
  )
})
