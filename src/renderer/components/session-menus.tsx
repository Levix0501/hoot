import {
  ArchiveIcon,
  Cancel01Icon,
  ComputerTerminal01Icon,
  Edit03Icon,
  MessageSquareIcon,
} from '@hugeicons/core-free-icons'
import { useState } from 'react'
import { useMessages } from '../lib/messages'
import { focusAfterOverlay, useAppStore, worktreeNameOf, type UiSession } from '../store/app-store'
import { hasChat, showChat, showsChat, useChatViews } from '../store/chat-view-store'
import type { PaneTab } from '../store/pane-layout'
import { Icon } from './icon'
import { contextMenuParts, dropdownMenuParts, type MenuParts } from './menu-parts'
import { TabMenu } from './tab-menus'
import { ContextMenuContent, ContextMenuItem, ContextMenuSeparator } from './ui/context-menu'
import { DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from './ui/dropdown-menu'

/**
 * Where the keyboard focus goes as a menu of a session closes: to the dialog
 * Rename… opened, which takes it, or else where it goes after a menu.
 */
function focusAfterSessionMenu(): HTMLElement | boolean {
  const { renamingSessionId, renamingSavedSessionId } = useAppStore.getState()
  return renamingSessionId === null && renamingSavedSessionId === null ? focusAfterOverlay() : false
}

/** The session a menu is of: a saved one by the id it is saved under, or one Hoot does not keep. */
export type MenuSession = { savedId: string } | { savedId: null; id: string }

/** An open session as its menus know it. */
export function menuSession({ id, savedSessionId }: UiSession): MenuSession {
  return savedSessionId === null ? { savedId: null, id } : { savedId: savedSessionId }
}

/** Opens the dialog that renames a session: a saved one, or one Hoot does not keep. */
export function renameSession(session: MenuSession): void {
  const { startRenaming, startRenamingSavedSession } = useAppStore.getState()
  if (session.savedId !== null) startRenamingSavedSession(session.savedId)
  else startRenaming(session.id)
}

/**
 * The class of the menus of a session's rows in the sidebar, which take the
 * pointer also where they lie over the window's top row, which drags the
 * window.
 */
const SESSION_MENU_CLASS = 'w-auto min-w-36 [app-region:no-drag]'

/**
 * What every menu of a session starts with: Rename…, unless `renames` is
 * false, as where the session goes by its worktree's name (see
 * `worktreeNameOf`); and for a saved session, Archive, which takes it to the
 * settings' Archive page.
 */
function SessionMenuEntries({
  components: { Item },
  session,
  renames,
  testId,
}: {
  components: MenuParts
  session: MenuSession
  renames: boolean
  /** The prefix of the items' test ids. */
  testId: string
}) {
  const t = useMessages()
  const archive = useAppStore((state) => state.archiveSession)
  const { savedId } = session
  return (
    <>
      {renames && (
        <Item onClick={() => renameSession(session)} data-testid={`${testId}-rename`}>
          <Icon icon={Edit03Icon} />
          {t.sessions.renameMenu}
        </Item>
      )}
      {savedId !== null && (
        <Item onClick={() => void archive(savedId)} data-testid={`${testId}-archive`}>
          <Icon icon={ArchiveIcon} />
          {t.sessions.archive}
        </Item>
      )}
    </>
  )
}

/**
 * The context menu of the rows that show a saved session: Rename… and Archive
 * (see `SessionMenuEntries`), and Close while it is open, as its close button
 * closes it. `testId` is the prefix of the items' test ids.
 */
export function SavedSessionMenu({
  savedId,
  renames,
  testId,
}: {
  savedId: string
  renames: boolean
  testId: string
}) {
  const t = useMessages()
  const open = useAppStore((state) =>
    state.sessions.find((session) => session.savedSessionId === savedId),
  )
  const close = useAppStore((state) => state.closeSavedSession)
  return (
    <ContextMenuContent className={SESSION_MENU_CLASS} finalFocus={focusAfterSessionMenu}>
      <SessionMenuEntries
        components={contextMenuParts}
        session={{ savedId }}
        renames={renames}
        testId={testId}
      />
      {open && (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem
            variant="destructive"
            onClick={() => close(savedId)}
            data-testid={`${testId}-close`}
          >
            <Icon icon={Cancel01Icon} />
            {t.common.close}
          </ContextMenuItem>
        </>
      )}
    </ContextMenuContent>
  )
}

/**
 * The context menu of the rows that show a session Hoot does not keep, such
 * as one started for an issue: Rename… (see `SessionMenuEntries`) and Close,
 * which takes it away.
 */
export function SessionMenu({
  session,
  renames,
  testId,
}: {
  session: UiSession
  renames: boolean
  testId: string
}) {
  const t = useMessages()
  const requestCloseSession = useAppStore((state) => state.requestCloseSession)
  return (
    <ContextMenuContent className={SESSION_MENU_CLASS} finalFocus={focusAfterSessionMenu}>
      <SessionMenuEntries
        components={contextMenuParts}
        session={menuSession(session)}
        renames={renames}
        testId={testId}
      />
      {renames && <ContextMenuSeparator />}
      <ContextMenuItem
        variant="destructive"
        onClick={() => requestCloseSession(session.id)}
        data-testid={`${testId}-close`}
      >
        <Icon icon={Cancel01Icon} />
        {t.common.close}
      </ContextMenuItem>
    </ContextMenuContent>
  )
}

/**
 * What shows a session as a chat, or its terminal again; nothing for one that
 * has no chat. It is what it was as the menu opened, also while that fades
 * out after a click.
 */
function ChatEntry({
  components: { Item },
  sessionId,
  testId,
}: {
  components: MenuParts
  sessionId: string
  testId: string
}) {
  const { chatView } = useMessages()
  const [{ has, chat }] = useState(() => {
    const state = useChatViews.getState()
    return { has: hasChat(state, sessionId), chat: showsChat(state, sessionId) }
  })
  if (!has) return null
  return (
    <Item onClick={() => showChat(sessionId, !chat)} data-testid={`${testId}-chat`}>
      <Icon icon={chat ? ComputerTerminal01Icon : MessageSquareIcon} />
      {chat ? chatView.showTerminal : chatView.showChat}
    </Item>
  )
}

/**
 * The menu of the title of the session on the main area's left side: what
 * shows the session as a chat, or its terminal again (see `ChatEntry`), what
 * every menu of a session starts with (see `SessionMenuEntries`), without
 * Rename… where the title is another name than the session's (see
 * `worktreeNameOf`), and Close, which takes it away.
 */
export function SessionTitleMenu({ session }: { session: UiSession }) {
  const t = useMessages()
  const renames = useAppStore((state) => worktreeNameOf(state, session) === null)
  const requestCloseSession = useAppStore((state) => state.requestCloseSession)
  const chat = useChatViews((state) => hasChat(state, session.id))
  const testId = 'session-title-menu'
  return (
    <DropdownMenuContent className={SESSION_MENU_CLASS} finalFocus={focusAfterSessionMenu}>
      <ChatEntry components={dropdownMenuParts} sessionId={session.id} testId={testId} />
      <SessionMenuEntries
        components={dropdownMenuParts}
        session={menuSession(session)}
        renames={renames}
        testId={testId}
      />
      {(renames || session.savedSessionId !== null || chat) && <DropdownMenuSeparator />}
      <DropdownMenuItem
        variant="destructive"
        onClick={() => requestCloseSession(session.id)}
        data-testid={`${testId}-close`}
      >
        <Icon icon={Cancel01Icon} />
        {t.common.close}
      </DropdownMenuItem>
    </DropdownMenuContent>
  )
}

/**
 * The context menu of the tab of an open Terminal session: Rename…, and what
 * closes tabs (see `TabMenu`).
 */
export function SessionTabMenu({
  session,
  renames,
  strip,
  tab,
}: {
  session: UiSession
  /** Whether it has Rename…: not where the tab goes by another name than the session's. */
  renames: boolean
  strip: string
  tab: PaneTab
}) {
  const testId = 'session-tab-context'
  const chat = useChatViews((state) => hasChat(state, session.id))
  return (
    <TabMenu strip={strip} tab={tab} testId={testId} finalFocus={focusAfterSessionMenu}>
      {(renames || session.savedSessionId !== null || chat) && (
        <>
          <ChatEntry components={contextMenuParts} sessionId={session.id} testId={testId} />
          {(renames || session.savedSessionId !== null) && (
            <SessionMenuEntries
              components={contextMenuParts}
              session={menuSession(session)}
              renames={renames}
              testId={testId}
            />
          )}
        </>
      )}
    </TabMenu>
  )
}
