import {
  Copy01Icon,
  Delete02Icon,
  FileDiffIcon,
  FolderOpenIcon,
  GitBranchPlusIcon,
  PlusSignIcon,
  Tick02Icon,
} from '@hugeicons/core-free-icons'
import type { SavedSessionInfo } from '../../shared/chats'
import { fileManagerName } from '../../shared/file-manager'
import { folderName } from '../../shared/paths'
import { isRemotePath } from '../../shared/remote'
import { api } from '../lib/api'
import { rich, useMessages } from '../lib/messages'
import { cn } from '../lib/utils'
import { isBeingDeleted, useAppStore, worktreeTitleOf, type UiSession } from '../store/app-store'
import type { ReadyWork } from '../store/changes-store'
import { agentsIn } from '../store/work-items'
import { listedSessions, type AnySession, type WorktreeRow } from '../store/worktree-rows'
import { Icon } from './icon'
import { MergeSubmenu } from './merge-menu-entries'
import { contextMenuParts, dropdownMenuParts, type MenuParts } from './menu-parts'
import { NewSessionMenuEntries } from './new-session-menu-entries'
import { PlaceTitle } from './place-row'
import { PlaceSessions } from './place-sessions'
import { useReadyWork } from './tasks/work-changes'
import { Badge } from './ui/badge'
import { WorktreeActions } from './worktree-actions'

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
 * merged, Done, as its button (see `DoneButton`); the agents to start a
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
 * A worktree in the sidebar: its title, which is its branch, and whether the
 * worktree is missing or locked (see `PlaceTitle`); under it the sessions
 * there, the first of which goes by the worktree's own name, where it has
 * one, such as the title of its issue (see `worktreeTitle`); and under them,
 * once it has something for the user to take over (see `useReadyWork`), its
 * buttons for that. While it is being deleted, all of it stays as it was,
 * faded, but for its title, which says so.
 */
export function WorktreeItem({
  projectRoot,
  worktree,
  sessions,
}: {
  projectRoot: string
  worktree: WorktreeRow
  sessions: readonly AnySession<UiSession, SavedSessionInfo>[]
}) {
  const t = useMessages()
  const { path, displayName, missing, locked } = worktree
  const deleting = useAppStore((state) => isBeingDeleted(state, path))
  const agents = useAppStore((state) => agentsIn(listedSessions(state).sessions, path).state)
  // Without a name of its own, it goes by its branch, which is its title.
  const ownName = useAppStore((state) => {
    const title = worktreeTitleOf(state, projectRoot, worktree)
    return title === displayName ? null : title
  })
  // What one on another computer changed is not read.
  const readable = !missing && !isRemotePath(projectRoot)
  const ready = useReadyWork(projectRoot, readable ? path : null, agents)
  const menu = { projectRoot, worktree, ready }
  return (
    <li
      inert={deleting}
      data-testid="worktree-item"
      data-project-root={projectRoot}
      data-worktree-path={path}
      data-missing={missing}
      data-locked={locked}
      data-deleting={deleting}
    >
      <PlaceTitle
        folder={{ projectRoot, worktreePath: path }}
        name={displayName === '' ? folderName(path) : displayName}
        missing={missing}
        deleting={deleting}
        marks={
          <>
            {missing && !deleting && (
              <Badge variant="outline" className="shrink-0" data-testid="worktree-missing">
                {t.worktrees.missing}
              </Badge>
            )}
            {locked && (
              <Badge variant="secondary" className="shrink-0" data-testid="worktree-locked">
                {t.worktrees.lockedBadge}
              </Badge>
            )}
          </>
        }
        menu={<WorktreeMenuEntries components={dropdownMenuParts} {...menu} testId="worktree" />}
        contextMenu={
          <WorktreeMenuEntries components={contextMenuParts} {...menu} testId="worktree-context" />
        }
        testId="worktree"
      />
      <div className={cn(deleting && 'opacity-50')}>
        <PlaceSessions sessions={sessions} firstName={ownName} />
        {ready !== null && (
          <WorktreeActions projectRoot={projectRoot} worktreePath={path} ready={ready} />
        )}
      </div>
    </li>
  )
}
