import { useMemo, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { folderName } from '../../shared/paths'
import { parseRemotePath } from '../../shared/remote'
import { sessionState, stateDescription, type SessionState } from '../lib/session-state'
import { currentSessionId, shownSessionName, useAppStore, type UiSession } from '../store/app-store'
import { useRemoteStore } from '../store/remote-store'
import { AgentIcon } from './provider-icon'
import { ChatMenu, SavedSessionMenu, SessionMenu } from './session-menus'
import { StateLight } from './state-light'
import { ContextMenu, ContextMenuTrigger } from './ui/context-menu'
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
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
  const worktree = useAppStore((state) =>
    session.worktreePath === null ? undefined : state.knownWorktrees[session.worktreePath],
  )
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
  if (session.worktreePath === null) return where
  return `${where} › ${worktree?.name ?? worktree?.displayName ?? folderName(session.worktreePath)}`
}

/**
 * A session's row in the Needs you group, on two lines: its agent's icon,
 * its name and its light, and under its name where it runs. A click shows
 * the session; its context menu is the one of its tab.
 */
function NeedsYouRow({ session, onOpen }: { session: UiSession; onOpen(): void }) {
  const shown = useAppStore((state) => currentSessionId(state) === session.id)
  const name = useAppStore((state) => shownSessionName(state, session))
  const where = useWhere(session)
  const state = sessionState(session)
  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={<SidebarMenuItem />}
        data-testid="needs-you-row"
        data-session-id={session.id}
        data-state={state}
      >
        <SidebarMenuButton
          render={<button type="button" />}
          isActive={shown}
          className="h-auto cursor-default items-start py-[5px]"
          onClick={onOpen}
        >
          <AgentIcon
            toolId={session.toolId}
            providerId={session.providerId}
            className="mt-0.5 size-4"
          />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate leading-5" data-session-name="">
              {name}
            </span>
            <span className="truncate text-xs leading-4 text-muted-foreground" data-user-text="">
              {where}
            </span>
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

/**
 * The sidebar's Needs you group, below its tabs, above Settings: every
 * session that waits on the user, of any project, computer or chat, those
 * waiting for an answer first, then those stopped by an error, then those
 * done; the newest first among each. A session shown from here keeps its
 * row until another is shown, though being viewed it no longer waits. Gone
 * while none waits; while many do, it scrolls, no higher than two fifths of
 * the sidebar.
 */
export function NeedsYouGroup() {
  const selectSession = useAppStore((state) => state.selectSession)
  const shown = useAppStore(currentSessionId)
  const needing = useAppStore(
    useShallow((state) =>
      state.sessions.filter((session) => NEEDING[sessionState(session)] !== undefined),
    ),
  )
  /** The session shown from a row here, with where its row was, until another is shown. */
  const [kept, setKept] = useState<{ id: string; rank: number } | null>(null)
  if (kept !== null && kept.id !== shown) setKept(null)
  const keptSession = useAppStore((state) =>
    kept === null ? undefined : state.sessions.find((session) => session.id === kept.id),
  )
  const rows = useMemo(() => {
    const ranked = needing.map((session) => ({
      session,
      rank: NEEDING[sessionState(session)] ?? 0,
    }))
    if (kept !== null && keptSession !== undefined && !needing.includes(keptSession)) {
      ranked.push({ session: keptSession, rank: kept.rank })
    }
    return ranked.toSorted((a, b) => a.rank - b.rank || b.session.createdAt - a.session.createdAt)
  }, [needing, kept, keptSession])
  if (rows.length === 0) return null
  return (
    <SidebarGroup
      className="no-scrollbar max-h-2/5 shrink-0 overflow-y-auto pb-0"
      data-testid="needs-you"
    >
      <SidebarGroupLabel>Needs you</SidebarGroupLabel>
      <SidebarMenu className="gap-px">
        {rows.map(({ session, rank }) => (
          <NeedsYouRow
            key={session.id}
            session={session}
            onOpen={() => {
              setKept({ id: session.id, rank })
              selectSession(session.id)
            }}
          />
        ))}
      </SidebarMenu>
    </SidebarGroup>
  )
}
