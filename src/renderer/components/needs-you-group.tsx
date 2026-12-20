import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { folderName } from '../../shared/paths'
import { parseRemotePath } from '../../shared/remote'
import { sessionState, stateDescription, type SessionState } from '../lib/session-state'
import {
  currentSessionId,
  shownSessionName,
  useAppStore,
  worktreeTitleOf,
  type UiSession,
} from '../store/app-store'
import { useRemoteStore } from '../store/remote-store'
import { AgentIcon } from './provider-icon'
import { ScrollingText } from './scrolling-text'
import { ChatMenu, SavedSessionMenu, SessionMenu } from './session-menus'
import { StateLight } from './state-light'
import { ContextMenu, ContextMenuTrigger } from './ui/context-menu'
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarSeparator,
} from './ui/sidebar'

/**
 * The states of a session that waits on the user, by how soon the group
 * lists it: waiting for an answer, stopped by an error or ended
 * unexpectedly, and done while it was not viewed.
 */
const NEEDING: Partial<Record<SessionState, number>> = {
  waiting: 0,
  error: 1,
  'ended-unexpectedly': 1,
  done: 2,
}

/**
 * Where a session runs, as its row says it: its project, and after it its
 * worktree, for another computer's project after that computer's name; or
 * Chat.
 */
function useWhere(session: UiSession): string {
  const computers = useRemoteStore((state) => state.remote?.computers)
  const projects = useAppStore((state) => state.projects)
  const worktree = useAppStore((state) => {
    if (session.worktreePath === null) return null
    const known = state.knownWorktrees[session.worktreePath]
    return known === undefined
      ? folderName(session.worktreePath)
      : worktreeTitleOf(state, session.projectRoot, known)
  })
  if (session.chatId !== null) return 'Chat'
  const remote = parseRemotePath(session.projectRoot)
  const computer =
    remote === null ? undefined : computers?.find((entry) => entry.id === remote.computerId)
  const project =
    (remote === null
      ? projects.find((entry) => entry.root === session.projectRoot)?.name
      : computer?.projects.find((entry) => entry.root === remote.path)?.name) ??
    folderName(session.projectRoot)
  const where = computer === undefined ? project : `${computer.name} · ${project}`
  return worktree === null ? where : `${where} › ${worktree}`
}

/**
 * A session's row in the Needs you group, on two lines: its agent's icon,
 * its name and its light, and under its name where it runs; each line, cut
 * off, scrolls while the pointer is on the row (see `ScrollingText`). A
 * click shows the session; its context menu is the one of its tab.
 */
function NeedsYouRow({ session, onOpen }: { session: UiSession; onOpen(): void }) {
  const name = useAppStore((state) => shownSessionName(state, session))
  const where = useWhere(session)
  const state = sessionState(session)
  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={<SidebarMenuItem />}
        data-scroll-scope=""
        data-testid="needs-you-row"
        data-session-id={session.id}
        data-state={state}
      >
        <SidebarMenuButton
          render={<button type="button" />}
          className="h-auto cursor-default items-start py-[5px]"
          onClick={onOpen}
        >
          <AgentIcon
            toolId={session.toolId}
            providerId={session.providerId}
            className="mt-0.5 size-4"
          />
          <span className="flex min-w-0 flex-1 flex-col">
            <ScrollingText className="leading-5" fade="1.25rem" data-session-name="">
              {name}
            </ScrollingText>
            <ScrollingText
              className="text-xs leading-4 text-muted-foreground"
              fade="1.25rem"
              data-user-text=""
              data-testid="needs-you-row-where"
            >
              {where}
            </ScrollingText>
          </span>
          <StateLight state={state} className="mt-1" />
          <span className="sr-only">{stateDescription(state, session.exit)}</span>
        </SidebarMenuButton>
      </ContextMenuTrigger>
      {session.chatId !== null ? (
        <ChatMenu chatId={session.chatId} testId="needs-you-context" />
      ) : session.savedSessionId !== null ? (
        <SavedSessionMenu savedId={session.savedSessionId} testId="needs-you-context" />
      ) : (
        <SessionMenu session={session} testId="needs-you-context" />
      )}
    </ContextMenu>
  )
}

/** How soon the Needs you group lists a session that waits on the user (see `NEEDING`). */
function rank(session: UiSession): number {
  return NEEDING[sessionState(session)] ?? 0
}

/**
 * The sidebar's Needs you group, at the foot of what the sidebar shows beside
 * its column of projects, under a line: every session that waits on the
 * user, of any project, computer or chat, but the one shown, those waiting
 * for an answer first, then those stopped by an error, then those done; the
 * newest first among each. Gone while none waits; while many do, it scrolls,
 * no higher than two fifths of the sidebar.
 */
export function NeedsYouGroup() {
  const selectSession = useAppStore((state) => state.selectSession)
  const needing = useAppStore(
    useShallow((state) => {
      const shown = currentSessionId(state)
      return state.sessions.filter(
        (session) => session.id !== shown && NEEDING[sessionState(session)] !== undefined,
      )
    }),
  )
  const rows = useMemo(
    () => needing.toSorted((a, b) => rank(a) - rank(b) || b.createdAt - a.createdAt),
    [needing],
  )
  if (rows.length === 0) return null
  return (
    <>
      {/* Between the rows above and it, from edge to edge, 1px also in a low window. */}
      <SidebarSeparator className="mx-0 shrink-0" />
      <SidebarGroup
        className="no-scrollbar max-h-2/5 shrink-0 overflow-y-auto"
        data-testid="needs-you"
      >
        <SidebarGroupLabel>Needs you</SidebarGroupLabel>
        <SidebarMenu className="gap-px">
          {rows.map((session) => (
            <NeedsYouRow
              key={session.id}
              session={session}
              onOpen={() => selectSession(session.id)}
            />
          ))}
        </SidebarMenu>
      </SidebarGroup>
    </>
  )
}
