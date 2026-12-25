import { useDroppable } from '@dnd-kit/core'
import { horizontalListSortingStrategy, SortableContext, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  FolderOpenIcon,
  GlobeIcon,
  ListTodoIcon,
  PlusIcon,
  RepeatIcon,
  XIcon,
  type LucideIcon,
} from 'lucide-react'
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react'
import { useShallow } from 'zustand/react/shallow'
import { shownAddress } from '../../shared/browser'
import { entryName, folderKey, type PanelFolder } from '../../shared/files'
import { messages } from '../../shared/i18n/messages'
import type { ToolId } from '../../shared/tools'
import { useMessages } from '../lib/messages'
import { sessionState, type SessionState } from '../lib/session-state'
import { listedProject } from '../lib/sidebar-project'
import { cn } from '../lib/utils'
import {
  pageCloses,
  pageFolder,
  placeBranch,
  projectWorktreeRows,
  shownSessionName,
  tabPage,
  useAppStore,
  worktreeNameOf,
  type AppState,
  type UiSession,
} from '../store/app-store'
import {
  browserTabOf,
  useBrowserStore,
  type BrowserTab as BrowserTabState,
} from '../store/browser-store'
import { isUnsaved, useFilesStore } from '../store/files-store'
import { projectPage, type ProjectPageKind } from '../store/page-history'
import { layoutTabs, lookAlikes, tabTarget, type PaneTab } from '../store/pane-layout'
import { CHAT_TABS, tabKey, tabStrip } from '../store/session-order'
import { FileTabMenu } from './files/file-menus'
import { FileViewToggle, viewToggle } from './files/file-views'
import { NewTabPicker } from './new-tab-panel'
import { NewRoutineButton } from './routines/routines-page'
import { ScrollingText } from './scrolling-text'
import { menuSession, renameSession, SessionTabMenu } from './session-menus'
import { StateLight } from './state-light'
import { AgentIcon } from './provider-icon'
import { TasksButtons } from './tasks/tasks-page'
import { Button } from './ui/button'
import { ContextMenu, ContextMenuTrigger } from './ui/context-menu'
import { useComputers } from './use-sidebar-project'

/**
 * The corners of a tab and of the `+`: a quarter rounder than `rounded-lg`,
 * and drawn as superellipses, which meet the sides more smoothly than arcs.
 */
export const CORNERS = 'rounded-[12.5px] [corner-shape:superellipse(1.5)]'

/** A tab, on the main area's background so that it hides what it passes over while dragged. */
export const TAB = `group/tab relative flex h-7 w-full min-w-0 items-center bg-background px-2 ${CORNERS}`

/**
 * A tab's icon, name and light, in a row, which a file's tab ends early to
 * leave room for its close button when it shows; the name is 13px, with the
 * line height of `text-sm`.
 */
export const LABEL =
  'relative flex min-w-0 flex-1 items-center gap-2 text-[13px]/[calc(1.25/0.875)]'

/**
 * The shade of the current tab and of the tab being dragged, and of another
 * under the pointer or while its context menu is open.
 */
export function TabShade({ shaded }: { shaded: boolean }) {
  return (
    <div
      className={cn(
        'pointer-events-none absolute inset-0',
        CORNERS,
        shaded
          ? 'bg-secondary'
          : 'group-hover/tab:bg-secondary group-data-popup-open/tab:bg-secondary',
      )}
    />
  )
}

/** The branches that tabs show after their names (see `TabBranchesProvider`). */
const TabBranches = createContext<ReadonlyMap<PaneTab, string>>(new Map())

/** The name a tab shows; `null` for one of a project's own page, or one that is no longer open. */
function tabNameOf(state: AppState, strip: string, tab: PaneTab): string | null {
  const target = tabTarget(tab)
  if (target.kind === 'file') return entryName(target.path)
  if (target.kind === 'browser') {
    const page = browserTabOf(target.id)
    return page === undefined ? null : browserTabName(page)
  }
  const page = tabPage(state, strip, tab)
  if (page?.kind !== 'session') return null
  const session = state.sessions.find((candidate) => candidate.id === page.sessionId)
  return session === undefined ? null : shownSessionName(state, session)
}

/**
 * Tells the tabs of a row apart that go by the same name (see `lookAlikes`):
 * each of them shows the branch of its folder after it. The row's panes are
 * rendered in here.
 */
export function TabBranchesProvider({ strip, children }: { strip: string; children: ReactNode }) {
  // The names of web pages change there.
  useBrowserStore((state) => state.tabs)
  const branches = useAppStore(
    useShallow((state) => {
      const layout = state.layouts[strip]
      const named = (layout === undefined ? [] : layoutTabs(layout)).flatMap((tab) => {
        const name = tabNameOf(state, strip, tab)
        const folder = pageFolder(state, tabPage(state, strip, tab))
        return name === null || folder === null
          ? []
          : [{ tab, name, folder: folderKey(folder), at: folder }]
      })
      return new Map(
        lookAlikes(named).flatMap(({ tab, at }) => {
          const branch = placeBranch(state, at.projectRoot, at.worktreePath)
          return branch === null ? [] : [[tab, branch] as const]
        }),
      )
    }),
  )
  return <TabBranches value={branches}>{children}</TabBranches>
}

/** A tab's name, and in muted text what tells it from one that looks the same (see `TabBranchesProvider`). */
function TabName({ tab, name }: { tab: PaneTab; name: string }) {
  const branch = useContext(TabBranches).get(tab)
  if (branch === undefined) return name
  return (
    <>
      {name}{' '}
      <span className="ms-0.5 text-muted-foreground" data-testid="tab-branch">
        {branch}
      </span>
    </>
  )
}

/**
 * A tab's agent icon, its name, which fades out where it is cut off and
 * scrolls while the pointer is on the tab (see `ScrollingText`), and the
 * light of its session's state. With `closable`, the light gives way to the
 * tab's close button, which shows in its place, while the pointer is on the
 * tab or the keyboard focus in it.
 */
function TabLabel({
  toolId,
  providerId,
  name,
  state,
  closable = false,
}: {
  toolId: ToolId
  /** The provider its agent runs on, whose mark the icon carries. */
  providerId: string | null
  name: ReactNode
  state: SessionState
  closable?: boolean
}) {
  return (
    <>
      <AgentIcon toolId={toolId} providerId={providerId} className="size-4 shrink-0" />
      <span className="flex min-w-0 flex-1">
        <ScrollingText data-session-name="" data-testid="session-tab-name">
          {name}
        </ScrollingText>
      </span>
      {/*
        2px from the name rather than the row's 8px gap, leaving the name more
        room. It keeps its room while the close button shows over it, so that
        the name stays as it is.
      */}
      <StateLight
        state={state}
        className={cn(
          '-ms-1.5',
          closable && 'group-hover/tab:invisible group-has-focus-visible/tab:invisible',
        )}
        testId="session-tab-light"
      />
    </>
  )
}

/**
 * The session of a tab of a row, by the tab's key; the name it shows, that of
 * the session's row in the sidebar (see `shownSessionName`); and whether that
 * is the session's own, by which it can be renamed.
 */
function useTabSession(
  strip: string,
  key: string,
): { session: UiSession | undefined; name: string; renames: boolean } {
  const session = useAppStore((state) =>
    state.sessions.find((candidate) => tabStrip(candidate) === strip && tabKey(candidate) === key),
  )
  const name = useAppStore((state) =>
    session === undefined ? '' : shownSessionName(state, session),
  )
  const renames = useAppStore(
    (state) => session !== undefined && worktreeNameOf(state, session) === null,
  )
  return { session, name, renames }
}

/** The thin line that sets a tab off from the next one, when neither is the one its pane shows. */
function TabSeparator({ shown }: { shown: boolean }) {
  return (
    <div
      aria-hidden
      className={cn(
        'absolute end-0 h-3 w-px bg-border transition-opacity duration-150',
        shown ? 'opacity-100' : 'opacity-0',
      )}
      data-testid="session-tab-separator"
    />
  )
}

/** What a tab of a pane needs: its row, its pane, and whether its pane shows it. */
interface TabProps {
  strip: string
  paneId: string
  tab: PaneTab
  current: boolean
  separated: boolean
}

/**
 * A pane's tab of a session. Pressing it shows its session, with the
 * keyboard focus left out of the tab so that the session's terminal takes
 * it; moving the pointer 6px while pressing drags the tab instead. Its close
 * button shows in the place of its light while the pointer is on it, also on
 * the current tab, and closes the tab alone, as a middle click does too: the
 * session goes on, and its row in the sidebar shows it again. A double click
 * renames it, unless it goes by its worktree's name (see `worktreeNameOf`).
 */
function SessionTab({
  strip,
  paneId,
  tab,
  current,
  separated,
  sessionKey,
}: TabProps & { sessionKey: string }) {
  const t = useMessages()
  const { session, name, renames } = useTabSession(strip, sessionKey)
  const selectTab = useAppStore((state) => state.selectTab)
  const closeTab = useAppStore((state) => state.closeTab)
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({
    id: tab,
    data: { kind: 'tab', paneId, name },
  })
  const nodeRef = useRef<HTMLDivElement | null>(null)

  // When the tabs do not fit, the current one scrolls into view.
  useEffect(() => {
    if (current) nodeRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [current])

  if (session === undefined) return null
  return (
    <div
      ref={(node) => {
        setNodeRef(node)
        nodeRef.current = node
      }}
      // The tabs are 160px wide each, and narrow alike, down to 90px, when the
      // row is too short for them. While a tab is dragged, the one following
      // the pointer stands for it.
      className={cn(
        'relative flex w-40 min-w-[90px] items-center pe-1 [app-region:no-drag]',
        isDragging && 'opacity-0',
      )}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      data-testid="session-tab"
      data-tab-key={sessionKey}
      data-session-id={session.id}
      data-current={current}
      data-pane-tab=""
    >
      <ContextMenu>
        <ContextMenuTrigger
          className={TAB}
          {...listeners}
          data-scroll-scope=""
          onMouseDown={(event) => {
            if (event.button === 1) event.preventDefault()
            if (event.button !== 0) return
            event.preventDefault()
            selectTab(strip, tab)
          }}
          onAuxClick={(event) => {
            if (event.button !== 1) return
            event.preventDefault()
            closeTab(strip, tab)
          }}
          onDoubleClick={() => {
            if (renames) renameSession(menuSession(session))
          }}
        >
          <TabShade shaded={current} />
          <div
            role="tab"
            aria-selected={current}
            className={cn(LABEL, current ? 'text-foreground' : 'text-foreground/70')}
          >
            <TabLabel
              toolId={session.toolId}
              providerId={session.providerId}
              name={<TabName tab={tab} name={name} />}
              state={sessionState(session)}
              closable
            />
          </div>
          <Button
            variant="ghost"
            size="icon-xs"
            // Centered where the light is, it shows and hides at once, as the
            // light does: fading, the two would show at the same time for a
            // moment. Under the pointer, it takes the accent, out to its
            // edges, and keeps its color.
            className="pointer-events-none absolute inset-y-0 end-1 my-auto size-5 rounded-[10px] bg-clip-border text-foreground opacity-0 transition-none [corner-shape:superellipse(1.5)] group-hover/tab:pointer-events-auto group-hover/tab:opacity-100 hover:bg-accent focus-visible:pointer-events-auto focus-visible:opacity-100 dark:hover:bg-accent"
            // Pressing it neither shows nor drags the tab, and leaves the
            // keyboard focus where it is.
            onPointerDown={(event) => event.stopPropagation()}
            onMouseDown={(event) => {
              event.preventDefault()
              event.stopPropagation()
            }}
            onDoubleClick={(event) => event.stopPropagation()}
            onClick={() => closeTab(strip, tab)}
            aria-label={t.menu.closeTab}
            data-testid="session-tab-close"
          >
            {/*
              A 7.3px cross of 0.93px strokes: 1.77 of its 24 units at this
              size. Its strokes are drawn in the text's color and then dimmed
              to half as a whole, so that they do not add up where they cross.
            */}
            <XIcon className="size-[12.67px] opacity-50" strokeWidth={1.77} />
          </Button>
        </ContextMenuTrigger>
        <SessionTabMenu session={session} renames={renames} onClose={() => closeTab(strip, tab)} />
      </ContextMenu>
      <TabSeparator shown={separated} />
    </div>
  )
}

/**
 * A pane's tab of a file: its name, and right of it a dot while the file has
 * unsaved changes (red while they cannot be saved), where its close button
 * shows on the current tab and on another under the pointer. Pressing it
 * shows its file, whose editor takes the keyboard focus, and moving the
 * pointer 6px while pressing drags it; a middle click closes it. Its context
 * menu leads to where the file is, and closes it too (see `FileTabMenu`).
 */
function FileTab({
  strip,
  paneId,
  tab,
  current,
  separated,
  folderId,
  path,
}: TabProps & { folderId: string; path: string }) {
  const t = useMessages()
  const folder = useFilesStore((state) => state.folders[folderId]?.folder)
  const file = useFilesStore((state) =>
    state.folders[folderId]?.tabs.find((candidate) => candidate.path === path),
  )
  const selectTab = useAppStore((state) => state.selectTab)
  const closeTab = useAppStore((state) => state.closeTab)
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({
    id: tab,
    data: { kind: 'tab', paneId, name: entryName(path) },
  })
  const nodeRef = useRef<HTMLDivElement | null>(null)

  // When the tabs do not fit, the current one scrolls into view.
  useEffect(() => {
    if (current) nodeRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [current])

  if (folder === undefined || file === undefined) return null
  const text = file.content.kind === 'text' ? file.content.text : null
  const unsaved = text !== null && isUnsaved(text)
  const stuck = text !== null && (text.saveError !== null || text.conflict !== null || text.deleted)
  return (
    <div
      ref={(node) => {
        setNodeRef(node)
        nodeRef.current = node
      }}
      className={cn(
        'relative flex w-36 min-w-[72px] items-center pe-1 [app-region:no-drag]',
        isDragging && 'opacity-0',
      )}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      data-testid="file-tab"
      data-path={path}
      data-current={current}
      data-unsaved={unsaved}
      data-pane-tab=""
    >
      <ContextMenu>
        <ContextMenuTrigger
          className={TAB}
          title={path}
          {...listeners}
          data-scroll-scope=""
          onMouseDown={(event) => {
            if (event.button !== 0 && event.button !== 1) return
            event.preventDefault()
            if (event.button === 0) selectTab(strip, tab)
          }}
          onAuxClick={(event) => {
            if (event.button !== 1) return
            event.preventDefault()
            closeTab(strip, tab)
          }}
        >
          <TabShade shaded={current} />
          <div
            role="tab"
            aria-selected={current}
            className={cn(
              LABEL,
              current || unsaved ? 'pe-5' : 'group-hover/tab:pe-5',
              current ? 'text-foreground' : 'text-foreground/70',
            )}
          >
            <ScrollingText data-testid="file-tab-name">
              <TabName tab={tab} name={entryName(path)} />
            </ScrollingText>
          </div>
          {unsaved && (
            <span
              aria-label={t.files.unsavedChanges}
              className={cn(
                'pointer-events-none absolute inset-y-0 end-2.5 my-auto size-2 rounded-full group-hover/tab:opacity-0',
                stuck ? 'bg-destructive' : 'bg-foreground/45',
              )}
              data-testid="file-tab-unsaved"
            />
          )}
          <Button
            variant="ghost"
            size="icon-xs"
            className={cn(
              `absolute inset-y-0 end-1 my-auto size-5 rounded-[10px] bg-clip-border text-foreground transition-none hover:bg-accent dark:hover:bg-accent ${CORNERS}`,
              (!current || unsaved) &&
                'pointer-events-none opacity-0 group-hover/tab:pointer-events-auto group-hover/tab:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100',
            )}
            // Pressing it neither shows nor drags the tab, and leaves the
            // keyboard focus where it is.
            onPointerDown={(event) => event.stopPropagation()}
            onMouseDown={(event) => {
              event.preventDefault()
              event.stopPropagation()
            }}
            onDoubleClick={(event) => event.stopPropagation()}
            onClick={() => closeTab(strip, tab)}
            aria-label={t.tabs.closeFile}
            data-testid="file-tab-close"
          >
            <XIcon className="size-[12.67px] opacity-50" strokeWidth={1.77} />
          </Button>
        </ContextMenuTrigger>
        <FileTabMenu folder={folder} path={path} onClose={() => closeTab(strip, tab)} />
      </ContextMenu>
      <TabSeparator shown={separated} />
    </div>
  )
}

/** What a web page's tab is called: the page's title, or else its address; New Page while it is blank. */
export function browserTabName(tab: Pick<BrowserTabState, 'title' | 'url'>): string {
  return tab.title.trim() || shownAddress(tab.url) || messages().tabs.newPage
}

/** A web page's icon: the one it names, or a globe while it names none or it does not load. */
export function PageIcon({ favicon }: { favicon: string | null }) {
  const [failed, setFailed] = useState<string | null>(null)
  if (favicon === null || failed === favicon) {
    return <GlobeIcon className="size-4 shrink-0 opacity-70" strokeWidth={1.5} />
  }
  return (
    <img
      src={favicon}
      alt=""
      referrerPolicy="no-referrer"
      draggable={false}
      className="size-4 shrink-0 rounded-[3px] object-contain"
      onError={() => setFailed(favicon)}
    />
  )
}

/**
 * A pane's tab of a page: its icon and its name, where its close button shows
 * on the current tab and on another under the pointer, where it `closes`.
 * Pressing it shows its page, which takes the keyboard focus, and moving the
 * pointer 6px while pressing drags it; a middle click closes it.
 */
function PageTab({
  strip,
  paneId,
  tab,
  current,
  separated,
  icon,
  name,
  title,
  closes = true,
  testId,
  ...props
}: TabProps & {
  icon: ReactNode
  name: string
  title?: string
  closes?: boolean
  testId: string
  [data: `data-${string}`]: string
}) {
  const t = useMessages()
  const selectTab = useAppStore((state) => state.selectTab)
  const closeTab = useAppStore((state) => state.closeTab)
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({
    id: tab,
    data: { kind: 'tab', paneId, name },
  })
  const nodeRef = useRef<HTMLDivElement | null>(null)

  // When the tabs do not fit, the current one scrolls into view.
  useEffect(() => {
    if (current) nodeRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [current])

  return (
    <div
      ref={(node) => {
        setNodeRef(node)
        nodeRef.current = node
      }}
      className={cn(
        'relative flex w-40 min-w-[90px] items-center pe-1 [app-region:no-drag]',
        isDragging && 'opacity-0',
      )}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      data-testid={testId}
      data-current={current}
      data-pane-tab=""
      {...props}
    >
      <div
        className={TAB}
        title={title}
        {...listeners}
        data-scroll-scope=""
        onMouseDown={(event) => {
          if (event.button !== 0 && event.button !== 1) return
          event.preventDefault()
          if (event.button === 0) selectTab(strip, tab)
        }}
        onAuxClick={(event) => {
          if (event.button !== 1) return
          event.preventDefault()
          closeTab(strip, tab)
        }}
      >
        <TabShade shaded={current} />
        <div
          role="tab"
          aria-selected={current}
          className={cn(
            LABEL,
            current ? 'text-foreground' : 'text-foreground/70',
            closes && (current ? 'pe-5' : 'group-hover/tab:pe-5'),
          )}
        >
          {icon}
          <span className="flex min-w-0 flex-1">
            <ScrollingText data-testid={`${testId}-name`}>
              <TabName tab={tab} name={name} />
            </ScrollingText>
          </span>
        </div>
        {closes && (
          <Button
            variant="ghost"
            size="icon-xs"
            className={cn(
              `absolute inset-y-0 end-1 my-auto size-5 rounded-[10px] bg-clip-border text-foreground transition-none hover:bg-accent dark:hover:bg-accent ${CORNERS}`,
              !current &&
                'pointer-events-none opacity-0 group-hover/tab:pointer-events-auto group-hover/tab:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100',
            )}
            // Pressing it neither shows nor drags the tab, and leaves the
            // keyboard focus where it is.
            onPointerDown={(event) => event.stopPropagation()}
            onMouseDown={(event) => {
              event.preventDefault()
              event.stopPropagation()
            }}
            onDoubleClick={(event) => event.stopPropagation()}
            onClick={() => closeTab(strip, tab)}
            aria-label={t.tabs.closePage}
            data-testid={`${testId}-close`}
          >
            <XIcon className="size-[12.67px] opacity-50" strokeWidth={1.77} />
          </Button>
        )}
      </div>
      <TabSeparator shown={separated} />
    </div>
  )
}

/** A pane's tab of a web page: its icon and its title. */
function BrowserTab({ id, ...props }: TabProps & { id: string }) {
  const page = useBrowserStore((state) => state.tabs.find((candidate) => candidate.id === id))
  if (page === undefined) return null
  return (
    <PageTab
      {...props}
      icon={<PageIcon favicon={page.favicon} />}
      name={browserTabName(page)}
      title={page.url || undefined}
      testId="browser-tab"
      data-browser-id={id}
    />
  )
}

/** The icon of each of a project's own pages, which the sidebar's row that opens it has too. */
const PROJECT_PAGE_ICONS: Record<ProjectPageKind, LucideIcon> = {
  project: FolderOpenIcon,
  tasks: ListTodoIcon,
  routines: RepeatIcon,
}

/**
 * The icon and the name of a project's own page, those of the sidebar's row
 * that opens it: its default page goes by the project's name.
 */
function useProjectPageLabel(
  root: string,
  page: ProjectPageKind,
): { icon: ReactNode; name: string } {
  const t = useMessages()
  const projects = useAppStore((state) => state.projects)
  const computers = useComputers()
  const Icon = PROJECT_PAGE_ICONS[page]
  return {
    icon: <Icon className="size-4 shrink-0 opacity-70" />,
    name:
      page === 'project'
        ? (listedProject(projects, computers, root)?.project.name ?? '')
        : t.sidebar[page],
  }
}

/** A pane's tab of a project's own page; its default page's closes only beside others (see `pageCloses`). */
function ProjectPageTab({ page, ...props }: TabProps & { page: ProjectPageKind }) {
  const { strip } = props
  const { icon, name } = useProjectPageLabel(strip, page)
  const closes = useAppStore((state) => pageCloses(state, projectPage(strip, page)))
  return (
    <PageTab
      {...props}
      icon={icon}
      name={name}
      closes={closes}
      testId="page-tab"
      data-page={page}
    />
  )
}

/** A pane's tab: its session's, its file's, its web page's or its project's own page's. */
function PaneTabView(props: TabProps) {
  const target = tabTarget(props.tab)
  switch (target.kind) {
    case 'session':
      return <SessionTab {...props} sessionKey={target.key} />
    case 'file':
      return <FileTab {...props} folderId={target.folder} path={target.path} />
    case 'browser':
      return <BrowserTab {...props} id={target.id} />
    case 'page':
      return <ProjectPageTab {...props} page={target.page} />
  }
}

/** The copy of a tab that follows the pointer while the tab is dragged, shaded. */
export function DraggedTab({ strip, tab }: { strip: string; tab: PaneTab }) {
  const target = tabTarget(tab)
  const own = useProjectPageLabel(strip, target.kind === 'page' ? target.page : 'project')
  const key = target.kind === 'session' ? target.key : ''
  const { session, name } = useTabSession(strip, key)
  const page = useBrowserStore((state) =>
    target.kind === 'browser'
      ? state.tabs.find((candidate) => candidate.id === target.id)
      : undefined,
  )
  if (target.kind === 'session' && session === undefined) return null
  return (
    <div
      className={cn('flex h-full items-center pe-1', target.kind === 'file' ? 'w-36' : 'w-40')}
      data-testid="session-tab-dragged"
    >
      <div className={TAB}>
        <TabShade shaded />
        <div className={cn(LABEL, 'text-foreground')}>
          {session !== undefined ? (
            <TabLabel
              toolId={session.toolId}
              providerId={session.providerId}
              name={<TabName tab={tab} name={name} />}
              state={sessionState(session)}
            />
          ) : page !== undefined ? (
            <>
              <PageIcon favicon={page.favicon} />
              <span className="min-w-0 truncate">
                <TabName tab={tab} name={browserTabName(page)} />
              </span>
            </>
          ) : target.kind === 'page' ? (
            <>
              {own.icon}
              <span className="min-w-0 truncate">{own.name}</span>
            </>
          ) : (
            <span className="min-w-0 truncate">
              {target.kind === 'file' && <TabName tab={tab} name={entryName(target.path)} />}
            </span>
          )}
        </div>
      </div>
    </div>
  )
}

/**
 * The `+` after the tabs, which opens its menu or its panel, whose trigger
 * renders it, with its props merged in.
 */
function NewTabButton({
  label,
  testId,
  ...props
}: ComponentProps<typeof Button> & { label: string; testId: string }) {
  return (
    <Button
      {...props}
      variant="ghost"
      size="icon-sm"
      // Its shade, out to its edges, comes and goes at once, as a tab's
      // does: the accent under the pointer, which leaves its icon's color
      // alone, and the current tab's shade while its menu is open.
      className={`${CORNERS} bg-clip-border text-foreground transition-none [app-region:no-drag] hover:bg-accent aria-expanded:bg-secondary dark:hover:bg-accent dark:aria-expanded:bg-secondary`}
      aria-label={label}
      data-testid={testId}
    />
  )
}

/**
 * The icon of the `+` after the tabs: an 11px plus of 1.05px strokes, 1.48 of
 * its 24 units at this size, dimmed to half as a whole like the close
 * buttons' cross, and at full strength while its menu is open.
 */
function NewTabIcon() {
  return (
    <PlusIcon
      className="size-[17px] opacity-50 group-aria-expanded/button:opacity-100"
      strokeWidth={1.48}
    />
  )
}

/** Where a pane lies in the room of its row's panes: whether it reaches its top, left and right edges. */
export interface PaneEdges {
  top: boolean
  left: boolean
  right: boolean
}

/**
 * The tabs of a pane, in a row above it, whatever folder of the project each
 * is of, in the order dragging them sets. A pane at the top of the room has
 * them in the main area's top row, whose blank parts drag the window; the
 * right one leaves room there for the file panel's button while the panel is
 * hidden (the panel's own part of the row has it while it shows). The tab the
 * pane shows is the current one. A thin line sets off two tabs next to each
 * other when neither is the current one. Right after the last tab comes a
 * `+`, unless the pane is of no folder or of one that is missing: it opens in
 * this pane what is picked or typed in its panel, another session in the
 * folder of the tab the pane shows, a web page or a file of it (see
 * `NewTabPanel`). In a pane a split just added
 * (`pending`), it is open from the start, and the pane goes once it closes
 * with nothing picked. While the tabs do not fit, they scroll, and
 * the `+` stays at the end of the row; they fade out toward an end of the
 * row while more of them lie beyond it. An SVG or Markdown file's tab, when
 * the pane shows it, has a button at the row's right end that switches it
 * between its image or preview and its text, and a project's tasks and
 * routines have theirs there.
 */
export function PaneTabs({
  strip,
  paneId,
  tabs,
  active,
  folder,
  edges,
  filesShown,
  pending,
}: {
  strip: string
  paneId: string
  tabs: readonly PaneTab[]
  active: PaneTab | null
  /** The folder of the tab the pane shows; `null` in the row of no folder. */
  folder: PanelFolder | null
  edges: PaneEdges
  filesShown: boolean
  pending: boolean
}) {
  const t = useMessages()
  const listRef = useRef<HTMLDivElement>(null)
  const missing = useAppStore((state) =>
    folder === null
      ? false
      : folder.worktreePath === null
        ? state.projectFolders[folder.projectRoot]?.missing === true
        : (projectWorktreeRows(state, folder.projectRoot).find(
            (row) => row.path === folder.worktreePath,
          )?.missing ?? true),
  )
  const dropPendingPane = useAppStore((state) => state.dropPendingPane)
  const [menuOpen, setMenuOpen] = useState(pending)
  const { setNodeRef } = useDroppable({ id: `strip:${paneId}`, data: { kind: 'strip', paneId } })
  const shown = active === null ? null : tabTarget(active)
  const file = useFilesStore((state) =>
    shown?.kind === 'file'
      ? state.folders[shown.folder]?.tabs.find((candidate) => candidate.path === shown.path)
      : undefined,
  )
  const toggle = file === undefined ? null : viewToggle(file)

  // Whether more tabs lie beyond the start of the row and beyond its end, kept
  // on the row as `data-more-before` and `data-more-after` as it scrolls, as
  // it and its tabs change width, and as tabs come and go.
  useLayoutEffect(() => {
    const list = listRef.current
    if (list === null) return
    const update = () => {
      list.toggleAttribute('data-more-before', list.scrollLeft > 0.5)
      list.toggleAttribute(
        'data-more-after',
        list.scrollLeft + list.clientWidth < list.scrollWidth - 0.5,
      )
    }
    const resizes = new ResizeObserver(update)
    const observeTabs = () => {
      resizes.disconnect()
      resizes.observe(list)
      for (const tab of list.children) resizes.observe(tab)
    }
    observeTabs()
    const changes = new MutationObserver(observeTabs)
    changes.observe(list, { childList: true })
    list.addEventListener('scroll', update, { passive: true })
    return () => {
      resizes.disconnect()
      changes.disconnect()
      list.removeEventListener('scroll', update)
    }
  }, [])

  const onOpenChange = (open: boolean) => {
    setMenuOpen(open)
    // After a pick, which starts something in the pane first.
    if (!open && pending) setTimeout(() => dropPendingPane(paneId), 0)
  }

  return (
    <div
      ref={setNodeRef}
      className={cn(
        'flex shrink-0 items-center gap-3 pl-2',
        edges.top ? 'h-11.5 [app-region:drag]' : 'h-9',
        !edges.top || !edges.right
          ? 'pr-0'
          : strip === CHAT_TABS
            ? 'pr-[calc(--spacing(2)+var(--window-controls-width))]'
            : filesShown
              ? 'pr-0'
              : 'pr-[calc(--spacing(10)+var(--window-controls-width))]',
      )}
      data-testid="pane-tabs"
    >
      <div className="flex h-full min-w-0 flex-1 items-center pe-2">
        <div className="relative flex h-full min-w-0 items-center">
          <SortableContext items={tabs as PaneTab[]} strategy={horizontalListSortingStrategy}>
            <div
              ref={listRef}
              role="tablist"
              aria-label={t.tabs.label}
              className="peer/tabs flex h-full min-w-0 scroll-px-1 items-center gap-[3px] overflow-x-auto select-none [scrollbar-width:none]"
              data-testid="session-tabs"
            >
              {tabs.map((tab, index) => (
                <PaneTabView
                  key={tab}
                  strip={strip}
                  paneId={paneId}
                  tab={tab}
                  current={tab === active}
                  separated={
                    index < tabs.length - 1 && tab !== active && tabs[index + 1] !== active
                  }
                />
              ))}
            </div>
          </SortableContext>
          {/*
            The fades stay out of the area that drags the window. app-region
            is inherited, so they would take the top row's `drag` and, coming
            after the tabs, give it back to the ends of the first and the last
            tab: the last tab's close button would neither light up nor take a
            click. `initial` leaves them out, where `none` means `no-drag`.
          */}
          <div
            aria-hidden
            className="pointer-events-none absolute inset-y-0 start-0 z-10 w-10 bg-linear-to-l from-transparent to-background opacity-0 transition-opacity duration-150 [app-region:initial] peer-data-more-before/tabs:opacity-100"
          />
          <div
            aria-hidden
            className="pointer-events-none absolute inset-y-0 end-0 z-10 w-10 bg-linear-to-r from-transparent to-background opacity-0 transition-opacity duration-150 [app-region:initial] peer-data-more-after/tabs:opacity-100"
          />
        </div>
        {folder !== null && !missing && (
          <div className="flex shrink-0 items-center">
            <NewTabPicker
              folder={folder}
              paneId={paneId}
              render={<NewTabButton label={t.newTab.title} testId="session-tabs-new-session" />}
              open={menuOpen}
              onOpenChange={onOpenChange}
            >
              <NewTabIcon />
            </NewTabPicker>
          </div>
        )}
      </div>
      {shown?.kind === 'file' && file !== undefined && toggle !== null && (
        <FileViewToggle
          folderId={shown.folder}
          path={file.path}
          view={toggle.view}
          formatted={toggle.formatted}
        />
      )}
      {shown?.kind === 'page' && shown.page !== 'project' && (
        <div className="ms-auto flex shrink-0 items-center gap-1 ps-2 [app-region:no-drag]">
          {shown.page === 'tasks' ? (
            <TasksButtons root={strip} />
          ) : (
            <NewRoutineButton root={strip} />
          )}
        </div>
      )}
    </div>
  )
}
