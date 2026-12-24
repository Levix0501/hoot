import { BotIcon, GitBranchPlusIcon, GlobeIcon } from 'lucide-react'
import { useRef, type ComponentProps, type ReactNode } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { chatName, type SavedSessionInfo } from '../../shared/chats'
import { isRemotePath } from '../../shared/remote'
import { getTool } from '../../shared/tools'
import { useProjectAgentChoices } from '../lib/agent-choices'
import { useMessages } from '../lib/messages'
import { projectHue } from '../lib/project-badge'
import { listedProject } from '../lib/sidebar-project'
import { cn } from '../lib/utils'
import { closedProjectSessions, useAppStore } from '../store/app-store'
import { computerConnectionText } from './computer-group'
import { ProjectBadge } from './project-badge'
import { AgentIcon, MarkedAgentIcon } from './provider-icon'
import { SavedSessionMenu } from './session-menus'
import { TimeAgo } from './time-ago'
import { ToolIcon } from './tool-icon'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { ContextMenu, ContextMenuTrigger } from './ui/context-menu'
import { useComputers } from './use-sidebar-project'

/** How many of its closed sessions a project's page lists, the ones opened last. */
const SESSIONS_SHOWN = 6

const CARD = 'h-17 min-w-0 rounded-xl border bg-card'

/** A card of what a project's page starts: its icon over its name. */
function StartCard({
  icon,
  children,
  ...props
}: { icon: ReactNode } & Omit<ComponentProps<'button'>, 'className'>) {
  return (
    <button
      type="button"
      className={cn(
        CARD,
        'relative flex cursor-default flex-col justify-between p-3 text-left text-sm transition-colors outline-none select-none hover:bg-accent focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50',
      )}
      {...props}
    >
      {icon}
      {children}
    </button>
  )
}

/**
 * What can start in a project's own folder, a card each: its agents, titled
 * as in the menus, a Terminal session, and a web page. While the agents are
 * being found, as when Hoot has just started, blank cards hold their places.
 */
function StartCards({ root, disabled }: { root: string; disabled: boolean }) {
  const t = useMessages()
  const agents = useProjectAgentChoices(root)
  const enabled = useAppStore(
    (state) => state.providers?.agents.filter((agent) => agent.enabled).length ?? 0,
  )
  const newWorktreeSession = useAppStore((state) => state.newWorktreeSession)
  const newTerminalSession = useAppStore((state) => state.newTerminalSession)
  const openBrowser = useAppStore((state) => state.openBrowser)
  const showSettings = useAppStore((state) => state.showSettings)
  // A session is made before its page takes the place of this one: a second
  // click meanwhile starts no other.
  const starting = useRef(false)
  const start = async (agentId: string) => {
    if (starting.current) return
    starting.current = true
    try {
      await newWorktreeSession(root, null, agentId)
    } finally {
      starting.current = false
    }
  }
  const isRemote = isRemotePath(root)
  const places = agents === null && !isRemote ? Math.max(1, enabled) : 0
  // Two agents, with the cards after them, are two rows of two.
  const inTwos = (agents?.length ?? places) === 2
  return (
    <div
      role="group"
      aria-label={t.common.newSession}
      className={cn(
        'grid gap-2.5',
        inTwos
          ? 'grid-cols-[repeat(auto-fill,minmax(max(10rem,40%),1fr))]'
          : 'grid-cols-[repeat(auto-fill,minmax(10rem,1fr))]',
      )}
      data-testid="project-page-start"
    >
      {Array.from({ length: places }, (_, place) => (
        <div key={place} className={CARD} data-testid="project-page-agent-place" />
      ))}
      {agents?.map(({ id, harness, name, model, effort, mark }) => (
        <StartCard
          key={id}
          icon={<MarkedAgentIcon harness={harness} mark={mark} className="size-4" />}
          disabled={disabled}
          onClick={() => void start(id)}
          data-testid={`project-page-agent-${id}`}
        >
          <span className={cn('w-full truncate', model !== null && 'font-mono text-[13px]')}>
            {model ?? name}
          </span>
          {effort !== null && (
            <span className="absolute top-3 right-3 font-mono text-xs text-muted-foreground">
              {effort}
            </span>
          )}
        </StartCard>
      ))}
      {agents?.length === 0 && !isRemote && (
        <StartCard
          icon={<BotIcon className="size-4" />}
          onClick={() => showSettings('agents')}
          data-testid="project-page-set-up"
        >
          <span className="w-full truncate">{t.common.setUpAgent}</span>
        </StartCard>
      )}
      <StartCard
        icon={<ToolIcon toolId="shell" className="size-4" />}
        disabled={disabled}
        onClick={() => newTerminalSession(root, null)}
        data-testid="project-page-terminal"
      >
        <span className="w-full truncate">{getTool('shell').label}</span>
      </StartCard>
      <StartCard
        icon={<GlobeIcon className="size-4" />}
        disabled={disabled}
        onClick={() =>
          openBrowser(root, { projectRoot: root, worktreePath: null }, null, { focus: true })
        }
        data-testid="project-page-browser"
      >
        <span className="w-full truncate">{t.newTab.browser}</span>
      </StartCard>
    </div>
  )
}

/**
 * A closed session's row on its project's page: the agent's icon, the
 * session's name and when it was last opened. A click opens it again. Its
 * context menu is the one of its row in the sidebar.
 */
function ClosedSessionRow({ saved, disabled }: { saved: SavedSessionInfo; disabled: boolean }) {
  const openSavedSession = useAppStore((state) => state.openSavedSession)
  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={<li />}
        data-testid="project-page-session"
        data-saved-id={saved.id}
      >
        <button
          type="button"
          className="flex h-8 w-full min-w-0 cursor-default items-center gap-2.5 rounded-lg border border-transparent px-3 text-left text-sm outline-none select-none hover:bg-accent focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50"
          disabled={disabled}
          onClick={() => openSavedSession(saved.id)}
        >
          <AgentIcon
            toolId={saved.toolId}
            providerId={saved.providerId}
            className="size-4 shrink-0"
          />
          <span className="min-w-0 flex-1 truncate" data-session-name="">
            {chatName(saved)}
          </span>
          <TimeAgo at={saved.lastOpenedAt} />
        </button>
      </ContextMenuTrigger>
      <SavedSessionMenu savedId={saved.id} testId="project-page-session-context" />
    </ContextMenu>
  )
}

/** The closed sessions of a project and of its worktrees, the ones opened last (see `SESSIONS_SHOWN`). */
function ClosedSessionRows({ root, disabled }: { root: string; disabled: boolean }) {
  const t = useMessages()
  const closed = useAppStore(
    useShallow((state) => closedProjectSessions(state, root).slice(0, SESSIONS_SHOWN)),
  )
  if (closed.length === 0) return null
  return (
    <ul aria-label={t.sessions.closed(closed.length)} className="flex flex-col gap-px">
      {closed.map((saved) => (
        <ClosedSessionRow key={saved.id} saved={saved} disabled={disabled} />
      ))}
    </ul>
  )
}

/**
 * A project's own page, by its root, which the main area shows for it while
 * no tab is open in it: its badge and name over the branch checked out in its
 * folder, with the button that makes a new worktree beside them; what can
 * start in the folder (see `StartCards`); and the sessions closed last in it
 * and in its worktrees. Without its folder, only the name, marked as missing.
 * While the computer it is on is not connected, how that goes takes the
 * branch's place, and nothing on the page can be chosen.
 */
export function ProjectPage({ root }: { root: string }) {
  const t = useMessages()
  const projects = useAppStore((state) => state.projects)
  const listed = listedProject(projects, useComputers(), root)
  const folder = useAppStore((state) => state.projectFolders[root])
  const openNewWorktreeDialog = useAppStore((state) => state.openNewWorktreeDialog)
  // Another page takes its place once the project is gone.
  if (listed === null) return null
  const missing = folder?.missing === true
  const connection = listed.kind === 'remote' ? computerConnectionText(listed.computer) : null
  const isAway = connection !== null
  const underName = connection ?? folder?.displayName ?? ''
  return (
    <div
      className="flex min-h-0 flex-1 flex-col bg-background text-foreground"
      data-testid="project-page"
      data-project-root={root}
    >
      {/* The main area's part of the window's top row, which drags the window. */}
      <div className="h-11.5 shrink-0 [app-region:drag]" />
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-12">
        <div className="mx-auto mt-[11vh] flex w-full max-w-[38rem] flex-col gap-7">
          <div className="flex items-center gap-4">
            <ProjectBadge
              name={listed.project.name}
              hue={projectHue(listed.kind === 'local' ? listed.project.id : root)}
              className="size-11 rounded-xl text-base"
            />
            <div className="flex min-w-0 flex-1 flex-col">
              <div className="flex min-w-0 items-center gap-2.5">
                <h1
                  className="truncate text-xl leading-7 font-semibold tracking-tight"
                  data-testid="project-page-name"
                >
                  {listed.project.name}
                </h1>
                {missing && <Badge variant="outline">{t.projects.missing}</Badge>}
              </div>
              {underName !== '' && (
                <span
                  className="truncate text-[13px] leading-5 text-muted-foreground"
                  data-testid="project-page-under-name"
                >
                  {underName}
                </span>
              )}
            </div>
            {!missing && (
              <Button
                variant="outline"
                disabled={isAway}
                onClick={() => openNewWorktreeDialog(root)}
                data-testid="project-page-new-worktree"
              >
                <GitBranchPlusIcon />
                {t.common.newWorktree}
              </Button>
            )}
          </div>
          {!missing && (
            <>
              <StartCards root={root} disabled={isAway} />
              <ClosedSessionRows root={root} disabled={isAway} />
            </>
          )}
        </div>
      </div>
    </div>
  )
}
