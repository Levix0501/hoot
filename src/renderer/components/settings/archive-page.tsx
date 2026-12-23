import { Trash2Icon } from 'lucide-react'
import { useId } from 'react'
import { chatName, type ArchivedSessionInfo } from '../../../shared/chats'
import { messages } from '../../../shared/i18n/messages'
import { folderName } from '../../../shared/paths'
import { parseRemotePath, type RemoteComputer } from '../../../shared/remote'
import { projectLabel, type IssueProject } from '../../lib/issue-projects'
import { useMessages } from '../../lib/messages'
import { projectWorktreeRows, useAppStore, worktreeTitleOf } from '../../store/app-store'
import { useComputers, useIssueProjects } from '../issues/use-issue-projects'
import { AgentIcon } from '../provider-icon'
import { ScrollingText } from '../scrolling-text'
import { Button } from '../ui/button'

/**
 * The archived chats of a computer, or the archived sessions of a project,
 * under the name of the group.
 */
interface ArchiveGroup {
  /** What tells it from the other groups. */
  key: string
  /** The project's folder, or `null` for chats. */
  projectRoot: string | null
  /** The other computer it is of; `null` for this computer's. */
  computerId: string | null
  entries: ArchivedSessionInfo[]
}

/**
 * The archived chats of each computer and the archived sessions of each
 * project, each group in the order of its last archived one, as its entries
 * are.
 */
function archiveGroups(entries: readonly ArchivedSessionInfo[]): ArchiveGroup[] {
  const groups = new Map<string, ArchiveGroup>()
  for (const entry of entries) {
    const computerId = parseRemotePath(entry.projectRoot ?? entry.folder)?.computerId ?? null
    // No folder starts as the chats' keys do.
    const key = entry.projectRoot ?? `chats:${computerId ?? ''}`
    const group = groups.get(key)
    if (group) group.entries.push(entry)
    else groups.set(key, { key, projectRoot: entry.projectRoot, computerId, entries: [entry] })
  }
  return [...groups.values()]
}

/**
 * What a group of archived sessions is called: its project's name, or Chats,
 * with its computer's name before it for another computer's, such as
 * "Mac mini · api-server" or "Mac mini · Chats".
 */
function groupTitle(
  group: ArchiveGroup,
  projects: readonly IssueProject[],
  computers: readonly RemoteComputer[],
): string {
  const computer = computers.find(({ id }) => id === group.computerId)
  const named = (name: string) => (computer === undefined ? name : `${computer.name} · ${name}`)
  if (group.projectRoot === null) return named(messages().sidebar.chats)
  const project = projects.find(({ root }) => root === group.projectRoot)
  if (project !== undefined) return projectLabel(project)
  return named(folderName(group.projectRoot))
}

/** The name of the worktree an archived session was in, as its row shows it, or `null` for one of a project's own folder or a chat. */
function useWorktreeName(entry: ArchivedSessionInfo): string | null {
  return useAppStore((state) => {
    if (entry.projectRoot === null || entry.worktreePath === null) return null
    const worktree = projectWorktreeRows(state, entry.projectRoot).find(
      (row) => row.path === entry.worktreePath,
    )
    return worktree
      ? worktreeTitleOf(state, entry.projectRoot, worktree)
      : folderName(entry.worktreePath)
  })
}

/**
 * An archived session's row: the agent's icon, the session's name, after it
 * the worktree it was in, both scrolling while the pointer is on the row
 * when they are cut off (see `ScrollingText`), and at its right end a button
 * that deletes it for good, after a confirmation, and Unarchive, which
 * brings it back to the sidebar.
 */
function ArchivedRow({ entry }: { entry: ArchivedSessionInfo }) {
  const t = useMessages()
  const name = chatName(entry)
  const worktree = useWorktreeName(entry)
  const unarchiveSession = useAppStore((state) => state.unarchiveSession)
  const requestDeleteArchivedSession = useAppStore((state) => state.requestDeleteArchivedSession)
  return (
    <li
      className="flex items-center gap-3 px-4 py-3"
      data-scroll-scope=""
      data-testid="archive-row"
      data-session-id={entry.id}
      data-tool={entry.toolId}
    >
      <AgentIcon toolId={entry.toolId} providerId={entry.providerId} className="size-4 shrink-0" />
      <span className="flex min-w-0 flex-1 items-baseline gap-2">
        <ScrollingText
          className="text-sm"
          fade="1.25rem"
          data-session-name=""
          data-testid="archive-row-name"
        >
          {name}
        </ScrollingText>
        {worktree !== null && (
          <ScrollingText
            className="shrink-[2] text-xs text-muted-foreground"
            fade="1.25rem"
            data-user-text=""
            data-testid="archive-row-worktree"
          >
            {worktree}
          </ScrollingText>
        )}
      </span>
      <Button
        variant="ghost"
        size="icon-sm"
        className="text-destructive hover:bg-destructive/10 hover:text-destructive dark:hover:bg-destructive/20"
        aria-label={t.archive.deleteNamed(name)}
        // Its label names the session.
        data-user-text=""
        onClick={() => requestDeleteArchivedSession(entry.id)}
        data-testid="archive-row-delete"
      >
        <Trash2Icon />
      </Button>
      <Button
        variant="secondary"
        size="sm"
        onClick={() => void unarchiveSession(entry.id)}
        data-testid="archive-row-unarchive"
      >
        {t.archive.unarchive}
      </Button>
    </li>
  )
}

/** A group of archived sessions: its title (see `groupTitle`) above their rows. */
function ArchivedGroup({ group }: { group: ArchiveGroup }) {
  const heading = useId()
  const projects = useIssueProjects()
  const computers = useComputers()
  const { projectRoot, computerId } = group
  const title = groupTitle(group, projects, computers)
  return (
    <section
      className="flex flex-col gap-2"
      aria-labelledby={heading}
      data-testid="archive-group"
      data-project-root={projectRoot ?? undefined}
    >
      <h2
        id={heading}
        className="truncate text-sm font-medium"
        data-user-text={projectRoot === null && computerId === null ? undefined : ''}
      >
        {title}
      </h2>
      <ul className="flex flex-col divide-y overflow-hidden rounded-xl border">
        {group.entries.map((entry) => (
          <ArchivedRow key={entry.id} entry={entry} />
        ))}
      </ul>
    </section>
  )
}

/**
 * The settings' Archive page: the archived chats and the archived sessions of
 * each project, this computer's and the other computers', in groups, the last
 * archived first. An archived session can be brought back to the sidebar, or
 * deleted for good after a confirmation, on the computer it is of.
 */
export function ArchivePage() {
  const t = useMessages()
  const archived = useAppStore((state) => state.archivedSessions)
  return (
    <div className="flex min-w-0 flex-1 flex-col bg-background" data-testid="archive-page">
      {/* The page's part of the window's top row, which drags the window. */}
      <div className="h-11.5 shrink-0 [app-region:drag]" />
      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-6">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 pt-2 pb-10">
          <h1 className="text-2xl font-semibold tracking-tight">{t.settings.nav.archive}</h1>
          {archived.length === 0 ? (
            <p className="text-sm text-muted-foreground" data-testid="archive-empty">
              {t.archive.none}
            </p>
          ) : (
            <div className="flex flex-col gap-6" data-testid="archive-list">
              {archiveGroups(archived).map((group) => (
                <ArchivedGroup key={group.key} group={group} />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
