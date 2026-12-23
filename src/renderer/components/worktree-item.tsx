import {
  CopyIcon,
  FileDiffIcon,
  FolderOpenIcon,
  GitBranchPlusIcon,
  MoreHorizontalIcon,
  PlusIcon,
  Trash2Icon,
} from 'lucide-react'
import { useState } from 'react'
import { chatName } from '../../shared/chats'
import { fileManagerName } from '../../shared/file-manager'
import { isRemotePath } from '../../shared/remote'
import { api } from '../lib/api'
import { rich, useMessages } from '../lib/messages'
import { cn } from '../lib/utils'
import {
  focusAfterOverlay,
  shownSessionName,
  useAppStore,
  worktreeTitleOf,
} from '../store/app-store'
import { showChanges } from '../store/review-store'
import type { WorktreeRow } from '../store/worktree-rows'
import { MergeSubmenu } from './merge-menu-entries'
import { contextMenuParts, dropdownMenuParts, type MenuParts } from './menu-parts'
import { NewSessionMenuEntries } from './new-session-menu-entries'
import { NewWorktreeSessionButton } from './new-worktree-session-button'
import { Chevron, GREY, INSET, LeftLight, LIGHT_LEFT, type Place } from './place-sessions'
import { AgentIcon } from './provider-icon'
import { LIGHT_UNDER_CLOSE, SessionArchiveButton, SessionCloseButton } from './session-row-actions'
import {
  BUTTON_TOP,
  ButtonsRoom,
  buttonsRight,
  PLACE_ROW,
  PlaceTitle,
  TWO_LINES,
} from './project-item'
import { TimeAgo } from './time-ago'
import { Badge } from './ui/badge'
import { CollapsibleTrigger } from './ui/collapsible'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from './ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from './ui/dropdown-menu'
import { SidebarMenuAction, SidebarMenuButton } from './ui/sidebar'
import { Spinner } from './ui/spinner'
import {
  useReadyWork,
  WorktreeActions,
  WorktreeActionsRoom,
  type ReadyWork,
} from './worktree-actions'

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
 * while its issue's agent stopped with changes to take over (see
 * `useReadyWork`), first Review, which opens its changes over the page; the
 * agents to start a session with in the worktree, and Terminal, which starts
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
  const title = useAppStore((state) => worktreeTitleOf(state, projectRoot, worktree))
  const { Item, Separator, Sub, SubTrigger, SubContent } = components

  const newWorktree = () => openNewWorktreeDialog(projectRoot, { path: worktree.path, name: title })
  const reveal = () => api.revealWorktree(projectRoot, worktree.path)
  const copyPath = () => api.copyWorktreePath(projectRoot, worktree.path)
  const remove = () => void removeMissingWorktree(projectRoot, worktree.path)
  const deleteIt = () => void deleteWorktree(projectRoot, worktree.path)

  const newSession = (
    <Sub>
      <SubTrigger data-testid={`${testId}-new-session`}>
        <PlusIcon />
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
          <Trash2Icon />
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
          <Item onClick={() => showChanges(ready.item.issue.id)} data-testid={`${testId}-review`}>
            <FileDiffIcon />
            {t.worktrees.review}
          </Item>
          <Separator />
        </>
      )}
      {newSession}
      <Item onClick={newWorktree} data-testid={`${testId}-new-worktree`}>
        <GitBranchPlusIcon />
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
          <FolderOpenIcon />
          {t.common.revealIn(fileManagerName(api.platform))}
        </Item>
      )}
      <Item onClick={copyPath} data-testid={`${testId}-copy-path`}>
        <CopyIcon />
        {t.common.copyPath}
      </Item>
      <Separator />
      <Item variant="destructive" onClick={deleteIt} data-testid={`${testId}-delete`}>
        <Trash2Icon />
        {t.common.delete}
      </Item>
      {worktree.locked && <LockNote worktree={worktree} />}
    </>
  )
}

/**
 * A worktree's row in the sidebar, below its project's sessions: a chevron
 * while it has several sessions, open or closed; the name it goes by (see
 * `worktreeTitle`), which scrolls while the pointer is on the row when it
 * is cut off, and whether it is missing or locked; under them, smaller and
 * lighter, its branch, also where that is its name. A click on it
 * expands or collapses the rows of its sessions below it (see
 * `PlaceSessions`), or without any, opens the menu of its `+`. While it is
 * collapsed, it stands for them: left of its chevron, the light of their
 * most pressing state (see `LIGHT_LEFT`), and while one of them is shown,
 * it is highlighted. Pointing at it, or moving the keyboard focus into it,
 * shows its `⋯` button, which opens the same menu as a right click, and
 * right of it, unless the worktree is missing, its `+`, whose menu starts a
 * session in the worktree with the agent chosen, or a Terminal session.
 *
 * With one session, open or closed, it is that session's row too, and
 * nothing expands below it: the session's agent icon stands in the place
 * of the chevron, faded while the session is closed, an open one's light
 * left of it, and a click shows the session, or opens it again. At its
 * right end, how long an open session's agent has been where it is (see
 * `UiSession.stateSince`), but a Terminal's, or how long ago a closed one
 * was last opened; there, while the pointer is on the row, the open
 * session's close button shows, as on the session's own row, or the closed
 * one's archive button.
 *
 * Once the agent of the worktree's issue stopped with changes for the user
 * to take over, Merge and Review are on a line of their own under its branch
 * (see `WorktreeActions`).
 *
 * While the worktree is being deleted, its row stays as it was, grey, but
 * for a spinner in the place of the light and Deleting… at its right end.
 */
export function WorktreeItem({
  projectRoot,
  worktree,
  place,
  expanded,
  deleting,
}: {
  projectRoot: string
  worktree: WorktreeRow
  place: Place
  /** Whether the rows of its sessions show, which they only can while it has several. */
  expanded: boolean
  deleting: boolean
}) {
  const t = useMessages()
  const [newSessionOpen, setNewSessionOpen] = useState(false)
  const title = useAppStore((state) => worktreeTitleOf(state, projectRoot, worktree))
  const selectSession = useAppStore((state) => state.selectSession)
  const openSavedSession = useAppStore((state) => state.openSavedSession)
  const branch = worktree.displayName === '' ? null : worktree.displayName
  const twoLines = branch !== null
  const count = place.sessions.length + place.closed.length
  // Its one session, whose row it is too.
  const open = count === 1 ? (place.sessions[0] ?? null) : null
  const closed = count === 1 ? (place.closed[0] ?? null) : null
  const openName = useAppStore((state) => (open === null ? null : shownSessionName(state, open)))
  const expandable = count > 1
  // Expanded, the rows below show the sessions themselves.
  const summary = expanded ? null : place.summary
  const since =
    open !== null
      ? open.toolId === 'shell'
        ? null
        : open.stateSince
      : (closed?.lastOpenedAt ?? null)
  const ready = useReadyWork(worktree)
  // Its branch or its line of buttons, or both, under its name.
  const stacked = twoLines || ready !== null
  // Its one session's button is at its end.
  const right = buttonsRight(open !== null || closed !== null)
  const className = cn(PLACE_ROW, INSET[1], stacked && TWO_LINES, deleting && GREY)

  const content = (
    <>
      <span
        className={cn(
          'relative flex size-4 shrink-0 items-center justify-center',
          stacked && 'mt-0.5',
          expandable &&
            'text-muted-foreground group-hover/menu-item:text-sidebar-accent-foreground',
        )}
        data-testid="worktree-chevron"
        data-session-icon={open !== null ? 'open' : closed !== null ? 'closed' : undefined}
      >
        {expandable && <Chevron expanded={expanded} />}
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
          summary && <LeftLight state={summary.state} testId="worktree-light" />
        )}
      </span>
      <PlaceTitle
        name={title}
        branch={branch}
        scrolling
        below={ready !== null && <WorktreeActionsRoom />}
        marks={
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
        }
        testId="worktree"
      />
      <ButtonsRoom one={worktree.missing} />
      {deleting ? (
        <span className="shrink-0 text-xs leading-5" data-testid="worktree-deleting">
          {t.worktrees.deleting}
        </span>
      ) : since !== null ? (
        <TimeAgo at={since} className={cn('leading-5', LIGHT_UNDER_CLOSE)} testId="worktree-time" />
      ) : (
        // Its one session's button's room.
        (open !== null || closed !== null) && <span className="size-3 shrink-0" aria-hidden />
      )}
      {summary && !deleting && <span className="sr-only">{summary.description}</span>}
    </>
  )

  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={<div />}
        className="group/menu-item relative"
        data-scroll-scope=""
        data-testid="worktree-item"
        data-project-root={projectRoot}
        data-worktree-path={worktree.path}
        data-missing={worktree.missing}
        data-locked={worktree.locked}
        data-deleting={deleting}
        data-session-id={open?.id}
        data-saved-id={closed?.id}
      >
        {expandable ? (
          <CollapsibleTrigger
            render={
              <SidebarMenuButton
                isActive={!expanded && place.current}
                className={className}
                data-testid="worktree-row"
              />
            }
          >
            {content}
          </CollapsibleTrigger>
        ) : (
          <SidebarMenuButton
            render={<button type="button" />}
            isActive={place.current}
            className={className}
            onClick={() => {
              if (open !== null) selectSession(open.id)
              else if (closed !== null) openSavedSession(closed.id)
              else if (!worktree.missing) setNewSessionOpen(true)
            }}
            data-testid="worktree-row"
          >
            {content}
          </SidebarMenuButton>
        )}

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
                aria-label={t.common.moreActions(title)}
                // Its label names the worktree.
                data-user-text=""
                data-testid="worktree-actions-button"
              />
            }
          >
            <MoreHorizontalIcon />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            className="w-auto min-w-48"
            finalFocus={focusAfterOverlay}
          >
            <WorktreeMenuEntries
              components={dropdownMenuParts}
              projectRoot={projectRoot}
              worktree={worktree}
              ready={ready}
              testId="worktree"
            />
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
            <PlusIcon />
          </NewWorktreeSessionButton>
        )}

        {/* Its one session's own button, as small as the session's row has it. */}
        {open !== null && (
          <SessionCloseButton
            session={open}
            name={openName ?? title}
            className="[&>svg]:size-3.5"
            testId="worktree-session-close"
          />
        )}
        {closed !== null && (
          <SessionArchiveButton
            id={closed.id}
            name={chatName(closed)}
            open={false}
            className="[&>svg]:size-3.5"
            testId="worktree-session-archive"
          />
        )}
        {ready !== null && (
          <WorktreeActions work={ready} className={cn(deleting && 'opacity-50')} />
        )}
      </ContextMenuTrigger>

      <ContextMenuContent className="w-auto min-w-48" finalFocus={focusAfterOverlay}>
        <WorktreeMenuEntries
          components={contextMenuParts}
          projectRoot={projectRoot}
          worktree={worktree}
          ready={ready}
          testId="worktree-context"
        />
      </ContextMenuContent>
    </ContextMenu>
  )
}
