import { chatName, type ChatInfo } from '../../shared/chats'
import { parseRemotePath } from '../../shared/remote'
import { sessionState, stateDescription } from '../lib/session-state'
import { cn } from '../lib/utils'
import { currentSessionId, isSessionRunning, useAppStore } from '../store/app-store'
import { useRemoteStore } from '../store/remote-store'
import {
  ArchiveButtonRoom,
  LIGHT_UNDER_CLOSE,
  ROW_WITH_CLOSE,
  SessionArchiveButton,
  SessionCloseButton,
} from './session-row-actions'
import { ScrollingText } from './scrolling-text'
import { ChatMenu } from './session-menus'
import { StateLight } from './state-light'
import { AgentIcon } from './provider-icon'
import { ContextMenu, ContextMenuTrigger } from './ui/context-menu'
import { SidebarMenuButton, SidebarMenuItem } from './ui/sidebar'

/**
 * A chat's row in the sidebar's Chats tab: the agent's icon, the chat's
 * name, after it, lighter, for another computer's chat, that computer's name,
 * and while it is open, as its tab shows, at its right end, the light of the
 * agent's state. While the pointer is on the row, its archive button
 * shows at the end of the name, and the light of an open chat gives way to
 * its close button. Cut off, the name scrolls while the pointer is on the row
 * (see `ScrollingText`). Click it to show the chat, continuing its
 * conversation when it is not open, and double-click it or use its context
 * menu to rename it. Its context menu also closes an open chat; its archive
 * button takes the chat out of the sidebar, to the settings' Archive page.
 */
export function ChatItem({ chat }: { chat: ChatInfo }) {
  const open = useAppStore((state) => state.sessions.find((session) => session.chatId === chat.id))
  const current = useAppStore((state) => {
    const id = currentSessionId(state)
    return (
      id !== null && state.sessions.some((entry) => entry.id === id && entry.chatId === chat.id)
    )
  })
  const openChat = useAppStore((state) => state.openChat)
  const startRenamingChat = useAppStore((state) => state.startRenamingChat)
  const computer = useRemoteStore((state) => {
    const remote = parseRemotePath(chat.folder)
    if (remote === null) return null
    return state.remote?.computers.find(({ id }) => id === remote.computerId)?.name ?? null
  })
  const name = chatName(chat)
  const state = open ? sessionState(open) : null

  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={<SidebarMenuItem />}
        data-scroll-scope=""
        data-testid="chat-item"
        data-chat-id={chat.id}
        data-tool={chat.toolId}
        data-running={open !== undefined && isSessionRunning(open)}
        data-current={current}
      >
        <SidebarMenuButton
          render={<button type="button" />}
          isActive={current}
          className={cn('w-full cursor-default text-left', ROW_WITH_CLOSE)}
          onClick={() => openChat(chat.id)}
          onDoubleClick={() => startRenamingChat(chat.id)}
          data-testid="chat-item-button"
        >
          <AgentIcon toolId={chat.toolId} providerId={chat.providerId} className="size-4" />
          <ScrollingText
            className="flex-auto"
            fade="1.25rem"
            data-session-name=""
            data-testid="chat-item-name"
          >
            {name}
          </ScrollingText>
          {/* The name gives way first, then this, from half the row. */}
          {computer !== null && (
            <span
              className="max-w-1/2 min-w-0 shrink-0 truncate text-muted-foreground"
              data-user-text=""
              data-testid="chat-item-computer"
            >
              {computer}
            </span>
          )}
          <ArchiveButtonRoom open={open !== undefined} />
          {open && state !== null && (
            <>
              <StateLight state={state} className={LIGHT_UNDER_CLOSE} testId="chat-light" />
              <span className="sr-only">{stateDescription(state, open.exit)}</span>
            </>
          )}
        </SidebarMenuButton>
        <SessionArchiveButton
          id={chat.id}
          name={name}
          open={open !== undefined}
          testId="chat-item-archive"
        />
        {open && <SessionCloseButton session={open} name={name} testId="chat-item-close" />}
      </ContextMenuTrigger>
      <ChatMenu chatId={chat.id} testId="chat-context" />
    </ContextMenu>
  )
}
