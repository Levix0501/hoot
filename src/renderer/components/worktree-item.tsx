import {
  Copy01Icon,
  Delete02Icon,
  EllipsisIcon,
  FileDiffIcon,
  FolderOpenIcon,
  GitBranchPlusIcon,
  PlusSignIcon,
  Tick02Icon,
} from '@hugeicons/core-free-icons'
import { memo, useState } from 'react'
import { chatName, type SavedSessionInfo } from '../../shared/chats'
import { fileManagerName } from '../../shared/file-manager'
import { isRemotePath } from '../../shared/remote'
import { api } from '../lib/api'
import { rich, useMessages } from '../lib/messages'
import { sessionState, stateDescription } from '../lib/session-state'
import { cn } from '../lib/utils'
import {
  currentSessionId,
  isBeingDeleted,
  ownSessionName,
  useAppStore,
  worktreeTitleOf,
  type UiSession,
} from '../store/app-store'
import type { ReadyWork } from '../store/changes-store'
import { agentsIn } from '../store/work-items'
import { listedSessions, type WorktreeRow } from '../store/worktree-rows'
import { Icon } from './icon'
import { MergeSubmenu } from './merge-menu-entries'
import { contextMenuParts, dropdownMenuParts, type MenuParts } from './menu-parts'
import { NewSessionMenuEntries } from './new-session-menu-entries'
import { NewWorktreeSessionButton } from './new-worktree-session-button'
import { GREY, INSET, LeftLight, LIGHT_LEFT } from './place-sessions'
import { AgentIcon } from './provider-icon'
import {
  focusAfterSessionMenu,
  menuSession,
  renameSession,
  SessionMenuEntries,
} from './session-menus'
import { SessionArchiveButton, SessionCloseButton } from './session-row-actions'
import {
  BUTTON_TOP,
  ButtonsRoom,
  buttonsRight,
  PLACE_ROW,
  PlaceTitle,
  TWO_LINES,
} from './project-item'
import { useReadyWork } from './tasks/work-changes'
import { Badge } from './ui/badge'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from './ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from './ui/dropdown-menu'
import { SidebarMenuAction, SidebarMenuButton, SidebarMenuItem } from './ui/sidebar'
import { Spinner } from './ui/spinner'
import { WorktreeActions, WorktreeActionsRoom } from './worktree-actions'

/**
 * What the menus say about a locked worktree, below Delete or Remove, which
 * the lock does not stop: it is there to be read first.
 */
function LockNote({ worktree }: { worktree: WorktreeRow }) {
  const t = useMessages()
  return (
    <p
      className="max-w-64 px-1.5 pt-0.5 pb-1 text-xs text-muted-foreground"
      data-testid="worktree-lock-note"
    >
      {worktree.lockReason
        ? rich(t.worktrees.locked(<span data-user-text="">{worktree.lockReason}</span>))
        : t.worktrees.lockedWithoutReason}
    </p>
  )
}

/**
 * What a worktree's `⋯` menu and its context menu hold, the same in both:
 * while it has something for the user to take over (see `useReadyWork`),
 * first Review, which shows its changes in their tab, or once they are
 * merged, Done, as its row's button (see `DoneButton`); the agents to start a
 * session with in the worktree, and Terminal, which starts
 * a Terminal session in it; New Worktree…, which opens the New Worktree
 * dialog for a worktree made from this one; Merge, which has the agent that
 * worked in it, or in one no agent worked in, the agent chosen, merge it into
 * the branch checked out in the project folder, leaving it as it is, as a
 * task's Merge on the Tasks page does (see `MergeSubmenu`), which is always
 * available, as the agent judges what to do about anything in the way;
 * Reveal in Finder (File Explorer on Windows) and
 * Copy Path; and Delete, which deletes it together with its branches, asking
 * first when that would lose work (see `deleteWorktree`). A missing
 * worktree's menus hold only Remove. Those of a worktree on another computer
 * offer that computer's agents, which merge it there, and have no Reveal.
 */
export function WorktreeMenuEntries({
  components,
  projectRoot,
  worktree,
  ready,
  testId,
}: {
  components: MenuParts
  projectRoot: string
  worktree: WorktreeRow
  /** What it has for the user to take over (see `useReadyWork`). */
  ready: ReadyWork | null
  /** The prefix of the items' test ids, which tells the `⋯` menu from the context menu. */
  testId: string
}) {
  const t = useMessages()
  const openNewWorktreeDialog = useAppStore((state) => state.openNewWorktreeDialog)
  const deleteWorktree = useAppStore((state) => state.deleteWorktree)
  const removeMissingWorktree = useAppStore((state) => state.removeMissingWorktree)
  const showChanges = useAppStore((state) => state.showChanges)
  const title = useAppStore((state) => worktreeTitleOf(state, projectRoot, worktree))
  const { Item, Separator, Sub, SubTrigger, SubContent } = components

  const newWorktree = () => openNewWorktreeDialog(projectRoot, { path: worktree.path, name: title })
  const reveal = () => api.revealWorktree(projectRoot, worktree.path)
  const copyPath = () => api.copyWorktreePath(projectRoot, worktree.path)
  const remove = () => void removeMissingWorktree(projectRoot, worktree.path)
  const deleteIt = () => void deleteWorktree(projectRoot, worktree.path)
  const finish = () => void deleteWorktree(projectRoot, worktree.path, 'done')

  const newSession = (
    <Sub>
      <SubTrigger data-testid={`${testId}-new-session`}>
        <Icon icon={PlusSignIcon} />
        {t.common.newSession}
      </SubTrigger>
      <SubContent className="w-auto min-w-56">
        <NewSessionMenuEntries
          components={components}
          projectRoot={projectRoot}
          worktreePath={worktree.path}
          testId="worktree-agent"
        />
      </SubContent>
    </Sub>
  )
  // A missing worktree can always be removed: also a locked one, whose lock
  // note shows below Remove, one Git no longer lists, and one with open
  // sessions, which Hoot asks to close first.
  if (worktree.missing) {
    return (
      <>
        <Item variant="destructive" onClick={remove} data-testid={`${testId}-remove`}>
          <Icon icon={Delete02Icon} />
          {t.common.remove}
        </Item>
        {worktree.locked && <LockNote worktree={worktree} />}
      </>
    )
  }

  return (
    <>
      {ready !== null && (
        <>
          {ready === 'merged' ? (
            <Item onClick={finish} data-testid={`${testId}-done`}>
              <Icon icon={Tick02Icon} />
              {t.worktrees.done}
            </Item>
          ) : (
            <Item
              onClick={() => showChanges(projectRoot, worktree.path)}
              data-testid={`${testId}-review`}
            >
              <Icon icon={FileDiffIcon} />
              {t.worktrees.review}
            </Item>
          )}
          <Separator />
        </>
      )}
      {newSession}
      <Item onClick={newWorktree} data-testid={`${testId}-new-worktree`}>
        <Icon icon={GitBranchPlusIcon} />
        {t.common.newWorktree}
      </Item>
      <MergeSubmenu
        components={components}
        projectRoot={projectRoot}
        worktreePath={worktree.path}
        testId={`${testId}-merge`}
        agentTestId="worktree-merge-agent"
      />
      {!isRemotePath(projectRoot) && (
        <Item onClick={reveal} data-testid={`${testId}-reveal`}>
          <Icon icon={FolderOpenIcon} />
          {t.common.revealIn(fileManagerName(api.platform))}
        </Item>
      )}
      <Item onClick={copyPath} data-testid={`${testId}-copy-path`}>
        <Icon icon={Copy01Icon} />
        {t.common.copyPath}
      </Item>
      <Separator />
      <Item variant="destructive" onClick={deleteIt} data-testid={`${testId}-delete`}>
        <Icon icon={Delete02Icon} />
        {t.worktrees.delete}
      </Item>
      {worktree.locked && <LockNote worktree={worktree} />}
    </>
  )
}

/**
 * A row of a worktree in the sidebar, which is that of one of its sessions:
 * the session's agent icon, faded while it is closed, and left of it the
 * light of an open one's state (see `LIGHT_LEFT`); its name, which scrolls
 * while the pointer is on the row when it is cut off; and under it, smaller
 * and lighter, the worktree's branch. While the pointer is on the row, the
 * open session's close button shows at the end of the name's line, or the
 * closed one's archive button. A click shows the session, or opens it again.
 *
 * The session made first of those there, open or closed (`first`), goes by
 * the worktree's own name, where it has one, such as the title of its issue
 * (see `worktreeTitle`), beside which is whether the worktree is missing or
 * locked; and once the worktree has something for the user to take over (see
 * `useReadyWork`), its buttons for that are on a line of their own under its
 * branch (see `WorktreeActions`). Any other session goes by its own name, by
 * which a double click renames it; a closed one is a `ClosedSessionItem`.
 *
 * Pointing at the row, or moving the keyboard focus into it, shows its `⋯`
 * button, which opens the same menu as a right click, of what can be done
 * with the session and with the worktree (see `SessionMenuEntries` and
 * `WorktreeMenuEntries`), and right of it, unless the worktree is missing,
 * its `+`, whose menu starts a session in the worktree with the agent
 * chosen, or a Terminal session. A worktree without any session, open or
 * closed, has a row of its own, without an icon, on which a click opens the
 * menu of its `+`.
 *
 * While the worktree is being deleted, its rows stay as they were, grey, but
 * for a spinner in the place of the light and Deleting… at the right end.
 */
export const WorktreeItem = memo(function WorktreeItem({
  projectRoot,
  worktree,
  open,
  closed,
  first,
}: {
  projectRoot: string
  worktree: WorktreeRow
  /** The open session whose row it is; `null` where that is a closed one's, or none's. */
  open: UiSession | null
  /** The closed session whose row it is; `null` where that is an open one's, or none's. */
  closed: SavedSessionInfo | null
  first: boolean
}) {
  const t = useMessages()
  const [newSessionOpen, setNewSessionOpen] = useState(false)
  const deleting = useAppStore((state) => isBeingDeleted(state, worktree.path))
  const agents = useAppStore(
    (state) => agentsIn(listedSessions(state).sessions, worktree.path).state,
  )
  // The worktree's first row alone reads what it changed, and none does on another computer.
  const readable = !worktree.missing && !isRemotePath(projectRoot)
  const ready = useReadyWork(projectRoot, readable ? worktree.path : null, agents, first)
  const title = useAppStore((state) => worktreeTitleOf(state, projectRoot, worktree))
  const openName = useAppStore((state) => (open === null ? null : ownSessionName(state, open)))
  const current = useAppStore((state) => open !== null && currentSessionId(state) === open.id)
  const selectSession = useAppStore((state) => state.selectSession)
  const openSavedSession = useAppStore((state) => state.openSavedSession)
  const branch = worktree.displayName === '' ? null : worktree.displayName
  const sessionName = openName ?? (closed === null ? null : chatName(closed))
  // Without a name of its own, a worktree goes by its branch, which is under the name.
  const goesByWorktree = sessionName === null || (first && title !== worktree.displayName)
  const name = goesByWorktree ? title : sessionName
  const session =
    open !== null ? menuSession(open) : closed !== null ? { savedId: closed.id } : null
  const state = open === null ? null : sessionState(open)
  const actions = first ? ready : null
  // Its branch or its line of buttons, or both, under its name.
  const stacked = branch !== null || actions !== null
  // Its session's button is at its end.
  const right = buttonsRight(session !== null)
  const className = cn(PLACE_ROW, INSET, stacked && TWO_LINES, deleting && GREY)

  const menuEntries = (components: MenuParts, testId: string) => (
    <>
      {session !== null && (session.savedId !== null || !goesByWorktree) && (
        <>
          <SessionMenuEntries
            components={components}
            session={session}
            renames={!goesByWorktree}
            testId={`${testId}-session`}
          />
          <components.Separator />
        </>
      )}
      <WorktreeMenuEntries
        components={components}
        projectRoot={projectRoot}
        worktree={worktree}
        ready={ready}
        testId={testId}
      />
    </>
  )

  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={<SidebarMenuItem inert={deleting} />}
        data-scroll-scope=""
        data-testid="worktree-item"
        data-project-root={projectRoot}
        data-worktree-path={worktree.path}
        data-first={first}
        data-missing={worktree.missing}
        data-locked={worktree.locked}
        data-deleting={deleting}
        data-session-id={open?.id}
        data-saved-id={closed?.id}
      >
        <SidebarMenuButton
          render={<button type="button" />}
          isActive={current}
          className={className}
          onClick={() => {
            if (open !== null) selectSession(open.id)
            else if (closed !== null) openSavedSession(closed.id)
            else if (!worktree.missing) setNewSessionOpen(true)
          }}
          onDoubleClick={() => {
            if (session !== null && !goesByWorktree) renameSession(session)
          }}
          data-testid="worktree-row"
        >
          <span
            className={cn(
              'relative flex size-4 shrink-0 items-center justify-center',
              stacked && 'mt-0.5',
            )}
            data-testid="worktree-session-icon"
            data-session-icon={open !== null ? 'open' : closed !== null ? 'closed' : undefined}
          >
            {open !== null && (
              <AgentIcon
                toolId={open.toolId}
                providerId={open.providerId}
                className={cn('size-3.5', deleting && 'opacity-50')}
              />
            )}
            {closed !== null && (
              <AgentIcon
                toolId={closed.toolId}
                providerId={closed.providerId}
                className="size-3.5 opacity-50"
              />
            )}
            {deleting ? (
              <span className={LIGHT_LEFT} aria-hidden>
                <Spinner className="size-3 scale-[0.8] text-muted-foreground" />
              </span>
            ) : (
              state !== null && <LeftLight state={state} testId="worktree-light" />
            )}
          </span>
          <PlaceTitle
            name={name}
            branch={branch}
            scrolling
            room={<ButtonsRoom one={worktree.missing} session={session !== null} />}
            below={actions !== null && <WorktreeActionsRoom />}
            marks={
              first && (
                <>
                  {worktree.missing && !deleting && (
                    <Badge variant="outline" className="shrink-0" data-testid="worktree-missing">
                      {t.worktrees.missing}
                    </Badge>
                  )}
                  {worktree.locked && (
                    <Badge variant="secondary" className="shrink-0" data-testid="worktree-locked">
                      {t.worktrees.lockedBadge}
                    </Badge>
                  )}
                </>
              )
            }
            testId="worktree"
          />
          {deleting && (
            <span className="shrink-0 text-xs leading-5" data-testid="worktree-deleting">
              {t.worktrees.deleting}
            </span>
          )}
          {open !== null && state !== null && !deleting && (
            <span className="sr-only">{stateDescription(state, open.exit)}</span>
          )}
        </SidebarMenuButton>

        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <SidebarMenuAction
                showOnHover
                // The button pointed at stands out on the highlighted row.
                className={cn(
                  'hover:bg-sidebar-foreground/10',
                  BUTTON_TOP,
                  worktree.missing ? right.last : right.first,
                )}
                aria-label={t.common.moreActions(name)}
                // Its label names what the row is of.
                data-user-text=""
                data-testid="worktree-actions-button"
              />
            }
          >
            <Icon icon={EllipsisIcon} />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            className="w-auto min-w-48"
            finalFocus={focusAfterSessionMenu}
          >
            {menuEntries(dropdownMenuParts, 'worktree')}
          </DropdownMenuContent>
        </DropdownMenu>

        {!worktree.missing && (
          <NewWorktreeSessionButton
            projectRoot={projectRoot}
            worktreePath={worktree.path}
            testId="worktree-new-session-agent"
            open={newSessionOpen}
            onOpenChange={setNewSessionOpen}
            render={
              <SidebarMenuAction
                showOnHover
                className={cn('hover:bg-sidebar-foreground/10', BUTTON_TOP, right.last)}
                aria-label={t.common.newSessionIn(title)}
                data-user-text=""
                data-testid="worktree-new-session-button"
              />
            }
          >
            <Icon icon={PlusSignIcon} />
          </NewWorktreeSessionButton>
        )}

        {open !== null && (
          <SessionCloseButton
            session={open}
            name={name}
            className="[&>svg]:size-3.5"
            testId="worktree-session-close"
          />
        )}
        {closed !== null && (
          <SessionArchiveButton
            id={closed.id}
            name={name}
            open={false}
            className="[&>svg]:size-3.5"
            testId="worktree-session-archive"
          />
        )}
        {actions !== null && (
          <WorktreeActions
            projectRoot={projectRoot}
            worktreePath={worktree.path}
            ready={actions}
            className={cn(deleting && 'opacity-50')}
          />
        )}
      </ContextMenuTrigger>

      <ContextMenuContent className="w-auto min-w-48" finalFocus={focusAfterSessionMenu}>
        {menuEntries(contextMenuParts, 'worktree-context')}
      </ContextMenuContent>
    </ContextMenu>
  )
})
