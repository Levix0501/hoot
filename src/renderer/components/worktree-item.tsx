import {
  CopyIcon,
  FolderOpenIcon,
  GitBranchPlusIcon,
  GitMergeIcon,
  MoreHorizontalIcon,
  PlusIcon,
  Trash2Icon,
} from 'lucide-react'
import { useState } from 'react'
import { chatName } from '../../shared/chats'
import { isRemotePath } from '../../shared/remote'
import { api } from '../lib/api'
import { cn } from '../lib/utils'
import {
  focusAfterOverlay,
  shownSessionName,
  useAppStore,
  worktreeTitleOf,
} from '../store/app-store'
import type { WorktreeRow } from '../store/worktree-rows'
import { contextMenuParts, dropdownMenuParts, type MenuParts } from './menu-parts'
import { NewSessionMenuEntries, ProjectAgentMenuEntries } from './new-session-menu-entries'
import { NewWorktreeSessionButton } from './new-worktree-session-button'
import { Chevron, INSET, SessionStack, type Place } from './place-sessions'
import { AgentIcon } from './provider-icon'
import { LIGHT_UNDER_CLOSE, SessionArchiveButton, SessionCloseButton } from './session-row-actions'
import {
  BUTTON_TOP,
  ButtonsRoom,
  buttonsRight,
  HIDDEN_UNDER_BUTTONS,
  PLACE_ROW,
  PlaceTitle,
  TWO_LINES,
} from './project-item'
import { StateLight } from './state-light'
import { Badge } from './ui/badge'
import { CollapsibleTrigger } from './ui/collapsible'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from './ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from './ui/dropdown-menu'
import { SidebarMenuAction, SidebarMenuButton } from './ui/sidebar'

/**
 * What the menus say about a locked worktree, below Delete or Remove, which
 * the lock does not stop: the agent chosen to delete it judges what to do.
 */
function LockNote({ worktree }: { worktree: WorktreeRow }) {
  return (
    <p
      className="max-w-64 px-1.5 pt-0.5 pb-1 text-xs text-muted-foreground"
      data-testid="worktree-lock-note"
    >
      This worktree is locked
      {worktree.lockReason ? (
        <>
          : <span data-user-text="">{worktree.lockReason}</span>
        </>
      ) : (
        '.'
      )}
    </p>
  )
}

/**
 * What a worktree's `⋯` menu and its context menu hold, the same in both: the
 * agents to start a session with in the worktree, and Terminal, which starts
 * a Terminal session in it; New Worktree…, which opens the New Worktree
 * dialog for a worktree made from this one; the agents to merge it with into
 * the branch checked out in the project folder, which the item names (only
 * "Merge & Delete" while the folder is on no branch), and then delete it with
 * its branch; Reveal in Finder (File Explorer on Windows) and Copy Path; and
 * the agents to delete it with, together with its branch, without merging.
 * Merge & Delete and Delete are always available, as the agent chosen judges
 * what to do about anything in the way. A missing worktree's menus hold only
 * Remove. Those of a worktree on another computer offer that computer's
 * agents, which merge and delete it there, and have no Reveal.
 */
export function WorktreeMenuEntries({
  components,
  projectRoot,
  worktree,
  testId,
}: {
  components: MenuParts
  projectRoot: string
  worktree: WorktreeRow
  /** The prefix of the items' test ids, which tells the `⋯` menu from the context menu. */
  testId: string
}) {
  const openNewWorktreeDialog = useAppStore((state) => state.openNewWorktreeDialog)
  const mergeAndDeleteWorktree = useAppStore((state) => state.mergeAndDeleteWorktree)
  const into = useAppStore((state) => state.projectFolders[projectRoot]?.branch ?? null)
  const deleteWorktree = useAppStore((state) => state.deleteWorktree)
  const removeMissingWorktree = useAppStore((state) => state.removeMissingWorktree)
  const title = useAppStore((state) => worktreeTitleOf(state, projectRoot, worktree))
  const { Item, Separator, Sub, SubTrigger, SubContent } = components

  const newWorktree = () => openNewWorktreeDialog(projectRoot, { path: worktree.path, name: title })
  const merge = (agentId: string) =>
    void mergeAndDeleteWorktree(projectRoot, worktree.path, agentId)
  const reveal = () => api.revealWorktree(projectRoot, worktree.path)
  const copyPath = () => api.copyWorktreePath(projectRoot, worktree.path)
  const remove = () => void removeMissingWorktree(projectRoot, worktree.path)
  const deleteWith = (agentId: string) => void deleteWorktree(projectRoot, worktree.path, agentId)

  const newSession = (
    <Sub>
      <SubTrigger data-testid={`${testId}-new-session`}>
        <PlusIcon />
        New Session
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
          Remove
        </Item>
        {worktree.locked && <LockNote worktree={worktree} />}
      </>
    )
  }

  return (
    <>
      {newSession}
      <Item onClick={newWorktree} data-testid={`${testId}-new-worktree`}>
        <GitBranchPlusIcon />
        New Worktree…
      </Item>
      <Sub>
        <SubTrigger data-testid={`${testId}-merge`}>
          <GitMergeIcon />
          {into === null ? (
            'Merge & Delete'
          ) : (
            // A long branch name widens the menu only so far, and is cut short
            // before what follows it.
            <span className="flex max-w-80 min-w-0">
              <span className="truncate">
                Merge into <span data-user-text="">{into}</span>
              </span>
              <span className="shrink-0 whitespace-pre"> & Delete</span>
            </span>
          )}
        </SubTrigger>
        <SubContent className="w-auto min-w-56">
          <ProjectAgentMenuEntries
            components={components}
            projectRoot={projectRoot}
            onSelect={merge}
            testId="worktree-merge-agent"
            failure="Could not start a session."
          />
        </SubContent>
      </Sub>
      {!isRemotePath(projectRoot) && (
        <Item onClick={reveal} data-testid={`${testId}-reveal`}>
          <FolderOpenIcon />
          Reveal in {api.fileManager}
        </Item>
      )}
      <Item onClick={copyPath} data-testid={`${testId}-copy-path`}>
        <CopyIcon />
        Copy Path
      </Item>
      <Separator />
      <Sub>
        <SubTrigger
          // Red like a destructive item, its icons too: marked as one, the
          // trigger no longer gives them the highlight's color.
          className="text-destructive focus:bg-destructive/10 focus:text-destructive data-open:bg-destructive/10 data-open:text-destructive data-popup-open:bg-destructive/10 data-popup-open:text-destructive dark:focus:bg-destructive/20 dark:data-open:bg-destructive/20 dark:data-popup-open:bg-destructive/20"
          data-variant="destructive"
          data-testid={`${testId}-delete`}
        >
          <Trash2Icon />
          Delete
        </SubTrigger>
        <SubContent className="w-auto min-w-56">
          <ProjectAgentMenuEntries
            components={components}
            projectRoot={projectRoot}
            onSelect={deleteWith}
            testId="worktree-delete-agent"
            failure="Could not start a session."
          />
        </SubContent>
      </Sub>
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
 * collapsed, it stands for them: at its right end, the agent icons of its
 * open sessions and the light of their most pressing state, and while one
 * of them is shown, it is highlighted. Pointing at it, or moving the
 * keyboard focus into it, shows its `⋯` button, which opens the same menu
 * as a right click, and right of it, unless the worktree is missing, its
 * `+`, whose menu starts a session in the worktree with the agent chosen,
 * or a Terminal session: both left of the light, in the place of the agent
 * icons.
 *
 * With one session, open or closed, it is that session's row too, and
 * nothing expands below it: the session's agent icon stands in the place
 * of the chevron, faded while the session is closed, and a click shows the
 * session, or opens it again. An open session's light is at its right end,
 * where, while the pointer is on the row, the session's close button shows,
 * as on the session's own row; a closed one's archive button shows there.
 */
export function WorktreeItem({
  projectRoot,
  worktree,
  place,
  expanded,
}: {
  projectRoot: string
  worktree: WorktreeRow
  place: Place
  /** Whether the rows of its sessions show, which they only can while it has several. */
  expanded: boolean
}) {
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
  // A closed session's archive button takes the place of a light.
  const right = buttonsRight(summary !== null || closed !== null)
  const className = cn(PLACE_ROW, INSET[1], twoLines && TWO_LINES)

  const content = (
    <>
      <span
        className={cn(
          'flex size-4 shrink-0 items-center justify-center',
          twoLines && 'mt-0.5',
          expandable &&
            'text-muted-foreground group-hover/menu-item:text-sidebar-accent-foreground',
        )}
        data-testid="worktree-chevron"
        data-session-icon={open !== null ? 'open' : closed !== null ? 'closed' : undefined}
      >
        {expandable && <Chevron expanded={expanded} />}
        {open !== null && (
          <AgentIcon toolId={open.toolId} providerId={open.providerId} className="size-3.5" />
        )}
        {closed !== null && (
          <AgentIcon
            toolId={closed.toolId}
            providerId={closed.providerId}
            className="size-3.5 opacity-50"
          />
        )}
      </span>
      <PlaceTitle
        name={title}
        branch={branch}
        scrolling
        marks={
          <>
            {worktree.missing && (
              <Badge variant="outline" className="shrink-0" data-testid="worktree-missing">
                Missing
              </Badge>
            )}
            {worktree.locked && (
              <Badge variant="secondary" className="shrink-0" data-testid="worktree-locked">
                Locked
              </Badge>
            )}
          </>
        }
        testId="worktree"
      />
      {expandable && !expanded && (
        <SessionStack
          sessions={place.sessions}
          className={cn(twoLines && 'h-5', HIDDEN_UNDER_BUTTONS)}
        />
      )}
      <ButtonsRoom one={worktree.missing} />
      {summary && (
        <>
          <StateLight
            state={summary.state}
            className={cn(twoLines && 'mt-1', open !== null && LIGHT_UNDER_CLOSE)}
            testId="worktree-light"
          />
          <span className="sr-only">{summary.description}</span>
        </>
      )}
      {closed !== null && (
        <span className={cn('size-2 shrink-0', twoLines && 'mt-1')} aria-hidden />
      )}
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
                aria-label={`More actions for ${title}`}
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
                aria-label={`New session in ${title}`}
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
      </ContextMenuTrigger>

      <ContextMenuContent className="w-auto min-w-48" finalFocus={focusAfterOverlay}>
        <WorktreeMenuEntries
          components={contextMenuParts}
          projectRoot={projectRoot}
          worktree={worktree}
          testId="worktree-context"
        />
      </ContextMenuContent>
    </ContextMenu>
  )
}
