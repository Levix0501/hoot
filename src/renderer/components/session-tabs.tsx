import { useDroppable } from '@dnd-kit/core'
import { horizontalListSortingStrategy, SortableContext, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { PlusIcon, XIcon } from 'lucide-react'
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactElement,
  type ReactNode,
} from 'react'
import { useShallow } from 'zustand/react/shallow'
import { chatName, type SavedSessionInfo } from '../../shared/chats'
import { entryName, type PanelFolder } from '../../shared/files'
import type { IssueStatus } from '../../shared/issues'
import type { ToolId } from '../../shared/tools'
import { STATUS_OPTIONS } from '../lib/issue-properties'
import { sessionState, type SessionState } from '../lib/session-state'
import { cn } from '../lib/utils'
import {
  closedSessionsOf,
  focusAfterOverlay,
  projectWorktreeRows,
  shownSessionName,
  useAppStore,
  type UiSession,
} from '../store/app-store'
import { isUnsaved, useFilesStore } from '../store/files-store'
import { tabTarget, type PaneTab } from '../store/pane-layout'
import { CHAT_TABS, tabKey, tabStrip } from '../store/session-order'
import { FileViewToggle, viewToggle } from './files/file-views'
import { StatusIcon } from './issues/issue-icons'
import { pickByDigit, PropertyMenuItems, type PropertyMenu } from './issues/property-menu'
import { StatusOptionIcon } from './issues/property-picker'
import { dropdownMenuParts } from './menu-parts'
import { NewChatMenuEntries } from './new-session-menu-entries'
import { NewWorktreeSessionButton } from './new-worktree-session-button'
import { ChatMenu, SavedSessionMenu, SessionMenu } from './session-menus'
import { StateLight } from './state-light'
import { AgentIcon } from './provider-icon'
import { Button } from './ui/button'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from './ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from './ui/dropdown-menu'
import { useTopRowInset } from './window-navigation'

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

/** The shade of the current tab and of the tab being dragged, and of another under the pointer. */
export function TabShade({ shaded }: { shaded: boolean }) {
  return (
    <div
      className={cn(
        'pointer-events-none absolute inset-0',
        CORNERS,
        shaded ? 'bg-secondary' : 'group-hover/tab:bg-secondary',
      )}
    />
  )
}

/**
 * A tab's agent icon, its name, which fades out where it is cut off, and the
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
  name: string
  state: SessionState
  closable?: boolean
}) {
  const nameRef = useRef<HTMLSpanElement>(null)

  // Whether the name is cut off. Its box is as wide as its text until the tab
  // cuts it off, so the box changes size whenever that may change.
  useLayoutEffect(() => {
    const element = nameRef.current
    if (element === null) return
    const observer = new ResizeObserver(() => {
      element.toggleAttribute('data-cut', element.scrollWidth > element.clientWidth)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  return (
    <>
      <AgentIcon toolId={toolId} providerId={providerId} className="size-4 shrink-0" />
      <span className="flex min-w-0 flex-1">
        <span
          ref={nameRef}
          className="min-w-0 overflow-hidden whitespace-nowrap data-cut:[mask-image:linear-gradient(to_right,black_calc(100%-1.75rem),transparent)]"
          data-session-name=""
          data-testid="session-tab-name"
        >
          {name}
        </span>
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
 * The session of a tab of a row, by the tab's key, and the name it shows:
 * the one of the session's saved session or chat, which keeps the last title
 * its agent set when the agent clears the terminal title, or else the
 * session's.
 */
function useTabSession(
  strip: string,
  key: string,
): { session: UiSession | undefined; name: string } {
  const session = useAppStore((state) =>
    state.sessions.find((candidate) => tabStrip(candidate) === strip && tabKey(candidate) === key),
  )
  const name = useAppStore((state) =>
    session === undefined ? '' : shownSessionName(state, session),
  )
  return { session, name }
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
 * the current tab, and closes its session, as a middle click does too; the
 * chat the session continues stays in the sidebar, and the saved session it
 * continues becomes one of the folder's closed tabs. A double click renames
 * it. Its context menu is its session's, as everywhere else (see
 * `session-menus.tsx`).
 */
function SessionTab({
  strip,
  paneId,
  tab,
  current,
  separated,
  sessionKey,
}: TabProps & { sessionKey: string }) {
  const { session, name } = useTabSession(strip, sessionKey)
  const selectTab = useAppStore((state) => state.selectTab)
  const requestCloseSession = useAppStore((state) => state.requestCloseSession)
  const startRenaming = useAppStore((state) => state.startRenaming)
  const startRenamingSavedSession = useAppStore((state) => state.startRenamingSavedSession)
  const startRenamingChat = useAppStore((state) => state.startRenamingChat)
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({
    id: tab,
    data: { kind: 'tab', paneId },
  })
  const nodeRef = useRef<HTMLDivElement | null>(null)

  // When the tabs do not fit, the current one scrolls into view.
  useEffect(() => {
    if (current) nodeRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [current])

  if (session === undefined) return null
  // A saved session or a chat is renamed itself, as its context menu renames it.
  const rename = () => {
    if (session.savedSessionId !== null) startRenamingSavedSession(session.savedSessionId)
    else if (session.chatId !== null) startRenamingChat(session.chatId)
    else startRenaming(session.id)
  }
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
          onMouseDown={(event) => {
            if (event.button === 1) event.preventDefault()
            if (event.button !== 0) return
            event.preventDefault()
            selectTab(strip, tab)
          }}
          onAuxClick={(event) => {
            if (event.button !== 1) return
            event.preventDefault()
            requestCloseSession(session.id)
          }}
          onDoubleClick={rename}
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
              name={name}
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
            onClick={() => requestCloseSession(session.id)}
            aria-label="Close Session"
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
        {session.savedSessionId !== null ? (
          <SavedSessionMenu savedId={session.savedSessionId} testId="session-tab-context" />
        ) : session.chatId !== null ? (
          <ChatMenu chatId={session.chatId} testId="session-tab-context" />
        ) : (
          <SessionMenu session={session} testId="session-tab-context" />
        )}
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
 * pointer 6px while pressing drags it; a middle click closes it.
 */
function FileTab({ strip, paneId, tab, current, separated, path }: TabProps & { path: string }) {
  const file = useFilesStore((state) =>
    state.folders[strip]?.tabs.find((candidate) => candidate.path === path),
  )
  const selectTab = useAppStore((state) => state.selectTab)
  const closeTab = useAppStore((state) => state.closeTab)
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({
    id: tab,
    data: { kind: 'tab', paneId },
  })
  const nodeRef = useRef<HTMLDivElement | null>(null)

  // When the tabs do not fit, the current one scrolls into view.
  useEffect(() => {
    if (current) nodeRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [current])

  if (file === undefined) return null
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
      <div
        className={TAB}
        title={path}
        {...listeners}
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
          <span className="min-w-0 truncate" data-testid="file-tab-name">
            {entryName(path)}
          </span>
        </div>
        {unsaved && (
          <span
            aria-label="Unsaved changes"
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
          aria-label="Close File"
          data-testid="file-tab-close"
        >
          <XIcon className="size-[12.67px] opacity-50" strokeWidth={1.77} />
        </Button>
      </div>
      <TabSeparator shown={separated} />
    </div>
  )
}

/**
 * Where the keyboard focus goes as an issue tab's context menu closes: where
 * it goes as any overlay closes, except back to the tab, which cannot take
 * it, so that it does not go to whatever had it before.
 */
function focusAfterTabMenu(): HTMLElement | boolean {
  const target = focusAfterOverlay()
  return target === true ? false : target
}

/**
 * A pane's tab of an issue: its status's icon and its title, and right of
 * them, on the current tab and on another under the pointer, its close
 * button. Pressing it shows its issue, and moving the pointer 6px while
 * pressing drags it; a middle click closes it. Its context menu changes the
 * issue's status, as the one of its row in the sidebar does.
 */
function IssueTab({
  strip,
  paneId,
  tab,
  current,
  separated,
  issueId,
}: TabProps & { issueId: number }) {
  const issue = useAppStore((state) => state.issues.find((candidate) => candidate.id === issueId))
  const selectTab = useAppStore((state) => state.selectTab)
  const closeTab = useAppStore((state) => state.closeTab)
  const updateIssue = useAppStore((state) => state.updateIssue)
  const [menuOpen, setMenuOpen] = useState(false)
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({
    id: tab,
    data: { kind: 'tab', paneId },
  })
  const nodeRef = useRef<HTMLDivElement | null>(null)

  // When the tabs do not fit, the current one scrolls into view.
  useEffect(() => {
    if (current) nodeRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [current])

  if (issue === undefined) return null
  const status: PropertyMenu<IssueStatus> = {
    Icon: StatusOptionIcon,
    options: STATUS_OPTIONS,
    value: issue.status,
    onChange: (next) => updateIssue(issue.id, { status: next }),
  }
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
      data-testid="issue-tab"
      data-issue-id={issueId}
      data-current={current}
      data-pane-tab=""
    >
      <ContextMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <ContextMenuTrigger
          className={TAB}
          {...listeners}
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
          <TabShade shaded={current || menuOpen} />
          <div
            role="tab"
            aria-selected={current}
            className={cn(
              LABEL,
              current ? 'pe-5' : 'group-hover/tab:pe-5',
              current ? 'text-foreground' : 'text-foreground/70',
            )}
          >
            <StatusIcon status={issue.status} className="size-3.5" />
            <span className="min-w-0 truncate" data-user-text="" data-testid="issue-tab-name">
              {issue.title}
            </span>
          </div>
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
            onClick={() => closeTab(strip, tab)}
            aria-label="Close Issue"
            data-testid="issue-tab-close"
          >
            <XIcon className="size-[12.67px] opacity-50" strokeWidth={1.77} />
          </Button>
        </ContextMenuTrigger>
        <ContextMenuContent
          className="min-w-44"
          finalFocus={focusAfterTabMenu}
          onKeyDown={pickByDigit(status, () => setMenuOpen(false))}
        >
          <PropertyMenuItems {...status} />
        </ContextMenuContent>
      </ContextMenu>
      <TabSeparator shown={separated} />
    </div>
  )
}

/** A pane's tab: its session's, its file's or its issue's. */
function PaneTabView(props: TabProps) {
  const target = tabTarget(props.tab)
  switch (target.kind) {
    case 'session':
      return <SessionTab {...props} sessionKey={target.key} />
    case 'file':
      return <FileTab {...props} path={target.path} />
    case 'issue':
      return <IssueTab {...props} issueId={target.issueId} />
  }
}

/**
 * A closed tab: a saved session of the row's folder that is not open, grey,
 * fitting its name up to a tab's width. A click opens the session again in
 * the tab's pane, where its tab comes last, and leaves the keyboard focus to
 * the session's terminal. Its context menu is the one of the session's tab.
 */
function ClosedTab({
  strip,
  paneId,
  saved,
}: {
  strip: string
  paneId: string
  saved: SavedSessionInfo
}) {
  const startInPane = useAppStore((state) => state.startInPane)
  const openSavedSession = useAppStore((state) => state.openSavedSession)
  return (
    <div
      className="relative flex max-w-40 shrink-0 items-center pe-1 [app-region:no-drag]"
      data-testid="closed-session-tab"
      data-saved-id={saved.id}
    >
      <ContextMenu>
        <ContextMenuTrigger
          className={TAB}
          onMouseDown={(event) => {
            if (event.button === 0) event.preventDefault()
          }}
          onClick={() => startInPane(strip, paneId, () => openSavedSession(saved.id))}
        >
          <TabShade shaded={false} />
          <div role="tab" aria-selected={false} className={cn(LABEL, 'text-muted-foreground')}>
            <AgentIcon
              toolId={saved.toolId}
              providerId={saved.providerId}
              className="size-4 shrink-0 opacity-50"
            />
            <span className="min-w-0 truncate" data-session-name="">
              {chatName(saved)}
            </span>
          </div>
        </ContextMenuTrigger>
        <SavedSessionMenu savedId={saved.id} testId="closed-session-tab-context" />
      </ContextMenu>
    </div>
  )
}

/**
 * The closed tabs of a folder's row (see `ClosedTab`), the one opened last
 * first, after a thin line. While the row is short, they give up their room
 * before the open tabs do, and scroll.
 */
function ClosedTabs({
  strip,
  paneId,
  folder,
}: {
  strip: string
  paneId: string
  folder: PanelFolder
}) {
  const closed = useAppStore(
    useShallow((state) => closedSessionsOf(state, folder.projectRoot, folder.worktreePath)),
  )
  if (closed.length === 0) return null
  return (
    <div
      className="flex h-full min-w-0 shrink-[1000] items-center overflow-x-auto ps-1 select-none [scrollbar-width:none]"
      data-testid="closed-session-tabs"
    >
      <div aria-hidden className="me-2 h-3 w-px shrink-0 bg-border" />
      {closed.map((saved) => (
        <ClosedTab key={saved.id} strip={strip} paneId={paneId} saved={saved} />
      ))}
    </div>
  )
}

/** The copy of a tab that follows the pointer while the tab is dragged, shaded. */
export function DraggedTab({ strip, tab }: { strip: string; tab: PaneTab }) {
  const target = tabTarget(tab)
  const key = target.kind === 'session' ? target.key : ''
  const { session, name } = useTabSession(strip, key)
  const issue = useAppStore((state) =>
    target.kind === 'issue'
      ? state.issues.find((candidate) => candidate.id === target.issueId)
      : undefined,
  )
  if (target.kind === 'session' && session === undefined) return null
  if (target.kind === 'issue' && issue === undefined) return null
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
              name={name}
              state={sessionState(session)}
            />
          ) : issue !== undefined ? (
            <>
              <StatusIcon status={issue.status} className="size-3.5" />
              <span className="min-w-0 truncate" data-user-text="">
                {issue.title}
              </span>
            </>
          ) : (
            <span className="min-w-0 truncate">
              {target.kind === 'file' ? entryName(target.path) : ''}
            </span>
          )}
        </div>
      </div>
    </div>
  )
}

/**
 * The `+` after the tabs, which opens its menu; a menu's trigger renders it,
 * with its props merged in.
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

/**
 * The `+` after the chats' tabs, drawn as `render` with `children` in it:
 * its menu lists the agents a chat can start with, as the right-click menu
 * of the Chats title does, and one of them starts a new chat. `run` runs
 * what is picked, and `open` with `onOpenChange` open and close the menu.
 */
function NewChatButton({
  render,
  children,
  run,
  open,
  onOpenChange,
}: {
  render: ReactElement
  children: ReactNode
  run: (start: () => unknown) => void
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const newChat = useAppStore((state) => state.newChat)
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger render={render}>{children}</DropdownMenuTrigger>
      <DropdownMenuContent className="w-auto min-w-48" finalFocus={focusAfterOverlay}>
        <NewChatMenuEntries
          components={dropdownMenuParts}
          onSelect={(agentId, computerId) => run(() => newChat(agentId, computerId))}
          testId="session-tabs-chat-agent"
        />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Where a pane lies in the room of its row's panes: whether it reaches its top, left and right edges. */
export interface PaneEdges {
  top: boolean
  left: boolean
  right: boolean
}

/**
 * The tabs of a pane, in a row above it: its sessions' and its files', in
 * the order dragging them sets. A pane at the top of the room has them in
 * the window's top row, whose blank parts drag the window; while the sidebar
 * slides, the left pane's left padding changes in step, keeping its tabs
 * clear of the navigation, and the right one leaves room for the window's
 * buttons on Windows, and for the file panel's button while the panel is
 * hidden (the panel's own part of the row has them while it shows). The tab
 * the pane shows is the current one. A thin line sets off two tabs next to
 * each other when neither is the current one. Right after the last tab
 * comes a `+`, unless the folder is missing: for a folder, one that starts
 * another session there in this pane, of an agent or a Terminal session, as
 * the `+` on its row in the sidebar does; for chats, one that starts a new
 * chat with the agent picked from its menu. In a pane a split just added
 * (`pending`), its menu is open from the start, and the pane goes once it
 * closes with nothing picked. While the tabs do not fit, they scroll, and
 * the `+` stays at the end of the row; they fade out toward an end of the
 * row while more of them lie beyond it. After the `+` of a folder's first
 * pane, the one at the room's top left, come the folder's closed tabs (see
 * `ClosedTabs`). An SVG or Markdown file's tab, when the pane shows it, has
 * a button at the row's right end that switches it between its image or
 * preview and its text.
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
  /** The folder of the row, `null` for the chats'. */
  folder: PanelFolder | null
  edges: PaneEdges
  filesShown: boolean
  pending: boolean
}) {
  const listRef = useRef<HTMLDivElement>(null)
  const inset = useTopRowInset()
  const missing = useAppStore((state) =>
    folder === null
      ? false
      : folder.worktreePath === null
        ? state.projectFolders[folder.projectRoot]?.missing === true
        : (projectWorktreeRows(state, folder.projectRoot).find(
            (row) => row.path === folder.worktreePath,
          )?.missing ?? true),
  )
  const startInPane = useAppStore((state) => state.startInPane)
  const dropPendingPane = useAppStore((state) => state.dropPendingPane)
  const [menuOpen, setMenuOpen] = useState(pending)
  const { setNodeRef } = useDroppable({ id: `strip:${paneId}`, data: { kind: 'strip', paneId } })
  const shownFile = active === null ? null : tabTarget(active)
  const file = useFilesStore((state) =>
    shownFile?.kind === 'file'
      ? state.folders[strip]?.tabs.find((candidate) => candidate.path === shownFile.path)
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

  const run = (start: () => unknown) => startInPane(strip, paneId, start)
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
        edges.top
          ? 'h-11.5 transition-[padding] duration-200 ease-linear [app-region:drag]'
          : 'h-9',
        !edges.top || !edges.right
          ? 'pr-0'
          : strip === CHAT_TABS
            ? 'pr-(--window-controls-width)'
            : filesShown
              ? 'pr-0'
              : 'pr-[calc(--spacing(10)+var(--window-controls-width))]',
      )}
      style={{ paddingLeft: edges.top && edges.left ? inset : undefined }}
      data-testid="pane-tabs"
    >
      <div className="flex h-full min-w-0 flex-1 items-center pe-2">
        <div className="relative flex h-full min-w-0 items-center">
          <SortableContext items={tabs as PaneTab[]} strategy={horizontalListSortingStrategy}>
            <div
              ref={listRef}
              role="tablist"
              aria-label="Tabs"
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
        {!missing && (
          <div className="flex shrink-0 items-center">
            {folder === null ? (
              <NewChatButton
                render={<NewTabButton label="New Chat" testId="session-tabs-new-chat" />}
                run={run}
                open={menuOpen}
                onOpenChange={onOpenChange}
              >
                <NewTabIcon />
              </NewChatButton>
            ) : (
              <NewWorktreeSessionButton
                projectRoot={folder.projectRoot}
                worktreePath={folder.worktreePath}
                testId="session-tabs-agent"
                render={<NewTabButton label="New Session" testId="session-tabs-new-session" />}
                run={run}
                open={menuOpen}
                onOpenChange={onOpenChange}
              >
                <NewTabIcon />
              </NewWorktreeSessionButton>
            )}
          </div>
        )}
        {/* In the first pane alone, whose tabs come first. */}
        {folder !== null && !missing && edges.top && edges.left && (
          <ClosedTabs strip={strip} paneId={paneId} folder={folder} />
        )}
      </div>
      {file !== undefined && toggle !== null && (
        <FileViewToggle
          folderId={strip}
          path={file.path}
          view={toggle.view}
          formatted={toggle.formatted}
        />
      )}
    </div>
  )
}
