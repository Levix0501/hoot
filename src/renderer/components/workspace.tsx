import {
  closestCenter,
  DndContext,
  defaultDropAnimation,
  DragOverlay,
  MeasuringStrategy,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
  type Active,
  type Collision,
  type CollisionDetection,
  type DragEndEvent,
  type DragMoveEvent,
  type DragOverEvent,
  type DragStartEvent,
  type DroppableContainer,
  type Over,
} from '@dnd-kit/core'
import { arrayMove } from '@dnd-kit/sortable'
import {
  memo,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react'
import { createPortal } from 'react-dom'
import { useShallow } from 'zustand/react/shallow'
import type { PanelFolder } from '../../shared/files'
import { dragAccessibility } from '../lib/drag-accessibility'
import { DragSensor } from '../lib/drag-sensor'
import { useMessages } from '../lib/messages'
import { cn } from '../lib/utils'
import {
  fileTabs,
  PANE_MIN_SIZE,
  rowFolder,
  setWorkspaceRoom,
  shownLayout,
  useAppStore,
  type UiSession,
} from '../store/app-store'
import { browserTabIds, useBrowserStore } from '../store/browser-store'
import { showsChat, useChatViews } from '../store/chat-view-store'
import { useFilesStore } from '../store/files-store'
import type { ProjectPageKind } from '../store/page-history'
import {
  browserTab,
  dividers,
  dropSide,
  focusedPane,
  movedDivider,
  nodeAt,
  paneBoxes,
  sessionTab,
  tabTarget,
  type Box,
  type Divider,
  type PaneLayout,
  type PaneTab,
  type Side,
} from '../store/pane-layout'
import { tabKey, tabStrip } from '../store/session-order'
import { BrowserBody } from './browser/browser-pane'
import { ChatView } from './chat-view/chat-view'
import { FileBody, FileEditProvider } from './files/file-views'
import { InfoBar } from './info-bar'
import { NewTabPage } from './new-tab-page'
import { ScheduledPage } from './scheduled/scheduled-page'
import { SessionEnded } from './session-ended'
import { DraggedTab, PaneTabs, type PaneEdges } from './session-tabs'
import { TasksPage } from './tasks/tasks-page'
import { ChangesPage } from './tasks/work-changes'
import { TerminalView } from './terminal-view'

/** A share of the room, as a CSS length. */
function share(value: number): string {
  return `${value * 100}%`
}

/** Whether two shares of the room are the same, but for rounding. */
function near(a: number, b: number): boolean {
  return Math.abs(a - b) < 1e-6
}

/**
 * The layout of a row of tabs as it shows: the one the store keeps for it,
 * holding just the tabs open there (see `shownLayout`).
 */
function useShownLayout(strip: string): PaneLayout | null {
  const raw = useAppStore((state) => state.layouts[strip])
  const sessions = useAppStore(
    useShallow((state) =>
      state.sessions
        .filter((session) => tabStrip(session) === strip)
        .map((session) => sessionTab(tabKey(session))),
    ),
  )
  const files = useFilesStore(useShallow((state) => fileTabs(state.folders, strip)))
  const browsers = useBrowserStore(
    useShallow((state) => browserTabIds(state.tabs, strip).map(browserTab)),
  )
  return useMemo(
    () => shownLayout(raw, [...sessions, ...files, ...browsers]),
    [raw, sessions, files, browsers],
  )
}

/**
 * A session shown in a pane: its terminal, or over it, where the user picked
 * that, the session as a chat (see `ChatView`), with the info bar under it
 * for a Claude Code session while it runs, and once it ended, why, with a
 * button that resumes it or closes it (see `SessionEnded`). The terminal, or
 * the chat, takes the keyboard focus while the pane is the focused one
 * (`focused`).
 */
const SessionBody = memo(function SessionBody({
  session,
  focused,
}: {
  session: UiSession
  focused: boolean
}) {
  const chat = useChatViews((state) => showsChat(state, session.id))
  return (
    <div
      className="flex min-h-0 flex-1 flex-col"
      data-testid="session"
      data-session-id={session.id}
      data-status={session.status}
      data-tool={session.toolId}
    >
      <div className="relative flex min-h-0 flex-1 flex-col">
        <TerminalView
          key={session.id}
          sessionId={session.id}
          focused={focused && !chat}
          covered={chat}
        />
        {chat && <ChatView key={`chat:${session.id}`} session={session} focused={focused} />}
      </div>
      {session.toolId === 'claude' && session.status !== 'exited' && (
        <InfoBar key={`info-bar:${session.id}`} sessionId={session.id} />
      )}
      <SessionEnded session={session} />
    </div>
  )
})

/** The pages of a project's own, by the project's root. */
const PROJECT_PAGES: Record<ProjectPageKind, ComponentType<{ root: string; focused: boolean }>> = {
  tasks: TasksPage,
  scheduled: ScheduledPage,
}

/**
 * What a pane shows of its tab: the tab's session, its file, its web page, its
 * project's own page, what its worktree changed, or for a new one, what can
 * open in its place.
 */
function PaneBody({
  strip,
  paneId,
  tab,
  focused,
}: {
  strip: string
  paneId: string
  tab: PaneTab
  focused: boolean
}) {
  const target = tabTarget(tab)
  if (target.kind === 'browser') return <BrowserBody id={target.id} />
  if (target.kind === 'page') {
    const Page = PROJECT_PAGES[target.page]
    return <Page root={target.projectRoot} focused={focused} />
  }
  if (target.kind === 'changes') {
    // The row is the worktree's, whose key is its path.
    return <ChangesPage projectRoot={target.projectRoot} worktreePath={strip} />
  }
  if (target.kind === 'new-tab') {
    return (
      <NewTabPage
        key={target.id}
        folder={rowFolder(strip, target.projectRoot)}
        id={target.id}
        paneId={paneId}
        focused={focused}
      />
    )
  }
  return <FolderBody strip={strip} tab={tab} focused={focused} />
}

/** What a pane shows of a session's tab or a file's. */
function FolderBody({ strip, tab, focused }: { strip: string; tab: PaneTab; focused: boolean }) {
  const target = tabTarget(tab)
  const key = target.kind === 'session' ? target.key : null
  const { folder: folderId, path } = target.kind === 'file' ? target : { folder: null, path: null }
  const session = useAppStore((state) =>
    key === null
      ? undefined
      : state.sessions.find(
          (candidate) => tabStrip(candidate) === strip && tabKey(candidate) === key,
        ),
  )
  const folder = useFilesStore((state) => (folderId === null ? undefined : state.folders[folderId]))
  const file = folder?.tabs.find((candidate) => candidate.path === path)
  if (session !== undefined) return <SessionBody session={session} focused={focused} />
  if (folder === undefined || file === undefined) return null
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="open-file" data-path={file.path}>
      <FileBody key={file.id} folder={folder.folder} tab={file} />
    </div>
  )
}

/** Where the box that shows where a dropped tab goes lies in a pane's body, by the side it splits off. */
const DROP_BOXES: Record<Side, CSSProperties> = {
  left: { left: 0, top: 0, width: '50%', height: '100%' },
  right: { left: '50%', top: 0, width: '50%', height: '100%' },
  top: { left: 0, top: 0, width: '100%', height: '50%' },
  bottom: { left: 0, top: '50%', width: '100%', height: '50%' },
}

/**
 * A pane: its tabs above, and the tab it shows below them. Pressing anywhere
 * in a pane that is not the focused one focuses it, and so does the keyboard
 * focus going into what it shows in another way, as by a right click, the Tab
 * key or files dropped on a terminal. While a tab is dragged over its body, a
 * box shows the half of it a new pane would take, fading in and moving from
 * one half to another as VS Code's does.
 */
function PaneView({
  strip,
  paneId,
  box,
  tabs,
  active,
  focused,
  split,
  folder,
  filesShown,
  drop,
}: {
  strip: string
  paneId: string
  box: Box
  tabs: readonly PaneTab[]
  active: PaneTab | null
  focused: boolean
  /** Whether other panes show beside it. */
  split: boolean
  folder: PanelFolder | null
  filesShown: boolean
  drop: Side | null
}) {
  const focusPane = useAppStore((state) => state.focusPane)
  const selectTab = useAppStore((state) => state.selectTab)
  const { setNodeRef } = useDroppable({ id: `body:${paneId}`, data: { kind: 'body', paneId } })
  const edges: PaneEdges = {
    top: near(box.y, 0),
    left: near(box.x, 0),
    right: near(box.x + box.width, 1),
  }
  return (
    <div
      className={cn(
        'absolute flex min-h-0 min-w-0 flex-col bg-background',
        !edges.left && 'border-l',
        !edges.top && 'border-t',
      )}
      style={{
        left: share(box.x),
        top: share(box.y),
        width: share(box.width),
        height: share(box.height),
      }}
      onPointerDownCapture={(event) => {
        if (focused || event.button !== 0) return
        if (event.target instanceof Element && event.target.closest('[data-pane-tab]')) return
        focusPane(strip, paneId)
      }}
      data-testid="pane"
      data-pane-id={paneId}
      data-focused={focused}
    >
      <PaneTabs
        strip={strip}
        paneId={paneId}
        tabs={tabs}
        active={active}
        focused={split ? focused : null}
        folder={folder}
        edges={edges}
        filesShown={filesShown}
      />
      <div
        ref={setNodeRef}
        className="relative flex min-h-0 flex-1 flex-col"
        onFocus={(event) => {
          if (focused || active === null) return
          // Not in a menu or dialog of what it shows, which is elsewhere in the page.
          if (event.currentTarget.contains(event.target)) selectTab(strip, active, false)
        }}
        data-testid="pane-body"
      >
        {active !== null && (
          <PaneBody strip={strip} paneId={paneId} tab={active} focused={focused} />
        )}
        {drop !== null && (
          <div
            aria-hidden
            className="pointer-events-none absolute z-20 animate-in rounded-md bg-foreground/10 fade-in-0"
            style={{
              ...DROP_BOXES[drop],
              animationDuration: '150ms',
              transition:
                'left 70ms ease-out, top 70ms ease-out, width 70ms ease-out, height 70ms ease-out',
            }}
            data-testid="pane-drop"
            data-side={drop}
          />
        )}
      </div>
    </div>
  )
}

/**
 * A line between two neighbors in a split, 6px wide to the pointer. Dragging
 * it resizes them, each keeping at least room for a few tabs and a few lines;
 * a double click shares the split's room evenly. While the pointer is on it,
 * or it is held, a line shows over it; while it is held, the resize cursor
 * shows wherever the pointer is, and the terminals keep their size until it
 * is let go of.
 */
function DividerHandle({
  strip,
  layout,
  divider,
  roomRef,
}: {
  strip: string
  layout: PaneLayout
  divider: Divider
  roomRef: RefObject<HTMLDivElement | null>
}) {
  const t = useMessages()
  const resizePanes = useAppStore((state) => state.resizePanes)
  const equalizePanes = useAppStore((state) => state.equalizePanes)
  const setPaneResizing = useAppStore((state) => state.setPaneResizing)
  const [held, setHeld] = useState(false)
  const across = divider.axis === 'row'
  const { box, position } = divider

  const onPointerDown = (down: ReactPointerEvent<HTMLElement>) => {
    if (down.button !== 0) return
    const split = nodeAt(layout.root, divider.path)
    const room = roomRef.current?.getBoundingClientRect()
    if (split?.kind !== 'split' || room === undefined) return
    down.preventDefault()
    const handle = down.currentTarget
    const { pointerId } = down
    handle.setPointerCapture(pointerId)
    const start = across ? down.clientX : down.clientY
    const sizes = split.sizes
    const size = { width: room.width, height: room.height }
    const onMove = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) return
      const delta = (across ? event.clientX : event.clientY) - start
      const next = movedDivider(
        layout,
        divider.path,
        divider.index,
        sizes,
        delta,
        size,
        PANE_MIN_SIZE,
      )
      if (next !== null) resizePanes(strip, divider.path, next)
    }
    const onUp = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) return
      handle.removeEventListener('pointermove', onMove)
      handle.removeEventListener('pointerup', onUp)
      handle.removeEventListener('pointercancel', onUp)
      setHeld(false)
      setPaneResizing(false)
    }
    handle.addEventListener('pointermove', onMove)
    handle.addEventListener('pointerup', onUp)
    handle.addEventListener('pointercancel', onUp)
    setHeld(true)
    setPaneResizing(true)
  }

  return (
    <>
      <div
        role="separator"
        aria-orientation={across ? 'vertical' : 'horizontal'}
        aria-label={t.tabs.resizePanes}
        className={cn(
          'group/divider absolute z-30 touch-none select-none [app-region:no-drag]',
          across ? 'cursor-col-resize' : 'cursor-row-resize',
        )}
        style={
          across
            ? {
                left: `calc(${share(position)} - 3px)`,
                top: share(box.y),
                width: 6,
                height: share(box.height),
              }
            : {
                top: `calc(${share(position)} - 3px)`,
                left: share(box.x),
                height: 6,
                width: share(box.width),
              }
        }
        onPointerDown={onPointerDown}
        onDoubleClick={() => equalizePanes(strip, divider.path)}
        data-testid="pane-divider"
        data-axis={divider.axis}
      >
        <div
          className={cn(
            'pointer-events-none absolute bg-foreground/25 opacity-0 transition-opacity duration-150 group-hover/divider:opacity-100',
            held && 'opacity-100',
            across ? 'inset-y-0 left-[3px] w-px' : 'inset-x-0 top-[3px] h-px',
          )}
        />
      </div>
      {held &&
        createPortal(
          <div
            className={cn(
              'fixed inset-0 z-[998] [app-region:no-drag]',
              across ? 'cursor-col-resize' : 'cursor-row-resize',
            )}
          />,
          document.body,
        )}
    </>
  )
}

/** The kind of what a collision is with: a tab, a pane's row of tabs, or a pane's body. */
function dropKind(collision: Collision): string | undefined {
  const data = collision.data?.droppableContainer?.data?.current as { kind?: string } | undefined
  return data?.kind
}

/**
 * What a dragged tab is over: in a pane's row of tabs, the tab nearest to the
 * pointer, or the row itself when it has none; otherwise the body of the
 * pane the pointer is in, if any.
 */
const collide: CollisionDetection = (args) => {
  const within = pointerWithin(args)
  const row = within.find((collision) => dropKind(collision) === 'strip')
  if (row !== undefined) {
    const paneId = String(row.id).slice('strip:'.length)
    const tabs = args.droppableContainers.filter((container) => {
      const data = container.data.current as { kind?: string; paneId?: string } | undefined
      return data?.kind === 'tab' && data.paneId === paneId
    })
    const nearest = closestCenter({ ...args, droppableContainers: tabs })
    return nearest.length > 0 ? nearest.slice(0, 1) : [row]
  }
  const body = within.find((collision) => dropKind(collision) === 'body')
  return body === undefined ? [] : [body]
}

/** The pane whose tabs hold `tab` while one is dragged, or `null`. */
function holderOf(
  items: Readonly<Record<string, readonly PaneTab[]>>,
  tab: PaneTab,
): string | null {
  for (const [paneId, tabs] of Object.entries(items)) if (tabs.includes(tab)) return paneId
  return null
}

/** A tab being dragged, the pane it came from, and where each pane's tabs show it meanwhile. */
interface Drag {
  tab: PaneTab
  from: string
  items: Readonly<Record<string, readonly PaneTab[]>>
}

/** Where the pointer was when a drag started. */
function startPoint(event: Event): { x: number; y: number } | null {
  return 'clientX' in event && 'clientY' in event
    ? { x: Number(event.clientX), y: Number(event.clientY) }
    : null
}

/** The name of a tab dragged, or dragged over; a pane has none. */
function tabName({ data }: Active | Over): string | undefined {
  return (data.current as { name?: string } | undefined)?.name
}

/**
 * The panes of a row of tabs, in the room the main area leaves beside the
 * file panel: each where its layout puts it, with 1px lines between them
 * that drag to resize them. A pane keeps its place in the page as panes are
 * split off it or removed, so the terminal it shows stays as it is. While a
 * pane is zoomed, it alone shows. A tab dragged within a row of tabs moves
 * there, the others making room; dragged to another pane's row, it moves
 * there; dropped anywhere on a pane's body, it goes into a new pane split
 * off the side nearest to the pointer, as in Ghostty (see `dropSide`). The
 * dragged tab follows the pointer, and while it is dragged, the pointer
 * shows a grab wherever it is, and no part of the window drags the window.
 */
export function Workspace({
  strip,
  folder,
  filesShown,
}: {
  strip: string
  /** The folder of the row; `null` for the row of no folder. */
  folder: PanelFolder | null
  filesShown: boolean
}) {
  const t = useMessages()
  const layout = useShownLayout(strip)
  const moveTab = useAppStore((state) => state.moveTab)
  const splitWithTab = useAppStore((state) => state.splitWithTab)
  const roomRef = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [zone, setZone] = useState<{ paneId: string; side: Side } | null>(null)
  // Whether the tab dropped last went into a row of tabs, where it slides into place.
  const [dropInRow, setDropInRow] = useState(true)
  // A press that moves the pointer less than 6px is a click.
  const sensors = useSensors(useSensor(DragSensor, { activationConstraint: { distance: 6 } }))

  // The room's size, which moving a divider with the keyboard needs.
  useLayoutEffect(() => {
    const room = roomRef.current
    if (room === null) return
    const observer = new ResizeObserver(() => {
      const { width, height } = room.getBoundingClientRect()
      setWorkspaceRoom({ width, height })
    })
    observer.observe(room)
    return () => observer.disconnect()
  }, [])

  if (layout === null) return <div ref={roomRef} className="relative min-h-0 flex-1" />
  const boxes = paneBoxes(layout)
  const split = boxes.size > 1
  const focused = focusedPane(layout)
  const tabsOf = (paneId: string) => drag?.items[paneId] ?? layout.panes[paneId]?.tabs ?? []

  const onDragStart = ({ active }: DragStartEvent) => {
    const tab = active.id as PaneTab
    const from = holderOf(
      Object.fromEntries(Object.entries(layout.panes).map(([id, pane]) => [id, pane.tabs])),
      tab,
    )
    if (from === null) return
    setDropInRow(true)
    setDrag({
      tab,
      from,
      items: Object.fromEntries(Object.entries(layout.panes).map(([id, pane]) => [id, pane.tabs])),
    })
  }

  const onDragOver = ({ active, over }: DragOverEvent) => {
    if (over === null) return
    const data = over.data.current as { kind?: string; paneId?: string } | undefined
    setDrag((current) => {
      if (current === null) return current
      const { tab } = current
      const holder = holderOf(current.items, tab)
      if (holder === null) return current
      if (data?.kind === 'body') {
        // Over a pane's body, the tab is back in its own pane meanwhile.
        if (holder === current.from) return current
        const original = layout.panes[current.from]?.tabs ?? []
        return {
          ...current,
          items: {
            ...current.items,
            [holder]: current.items[holder]!.filter((candidate) => candidate !== tab),
            [current.from]: original,
          },
        }
      }
      const to =
        data?.kind === 'strip' ? (data.paneId ?? null) : holderOf(current.items, over.id as PaneTab)
      if (to === null || to === holder) return current
      const others = (current.items[to] ?? []).filter((candidate) => candidate !== tab)
      let index = others.length
      if (data?.kind === 'tab') {
        const overIndex = others.indexOf(over.id as PaneTab)
        const moved = active.rect.current.translated
        const after =
          moved !== null && moved.left + moved.width / 2 > over.rect.left + over.rect.width / 2
        if (overIndex !== -1) index = overIndex + (after ? 1 : 0)
      }
      return {
        ...current,
        items: {
          ...current.items,
          [holder]: current.items[holder]!.filter((candidate) => candidate !== tab),
          [to]: [...others.slice(0, index), tab, ...others.slice(index)],
        },
      }
    })
  }

  const onDragMove = ({ collisions, activatorEvent, delta }: DragMoveEvent) => {
    // What the pointer is over after this move; the event's `over` is still
    // what it was over before it, so a move from a pane's body into a row of
    // tabs would show the box until the next move, and a drop then split.
    const container = collisions?.[0]?.data?.droppableContainer as DroppableContainer | undefined
    const data = container?.data.current as { kind?: string; paneId?: string } | undefined
    const rect = container?.rect.current ?? null
    const start = startPoint(activatorEvent)
    if (
      rect === null ||
      data?.kind !== 'body' ||
      data.paneId === undefined ||
      drag === null ||
      start === null
    ) {
      setZone((current) => (current === null ? current : null))
      return
    }
    const { paneId } = data
    const side = dropSide(
      start.x + delta.x - rect.left,
      start.y + delta.y - rect.top,
      rect.width,
      rect.height,
    )
    // A pane's only tab does not leave it empty for a pane split off it.
    const allowed = paneId !== drag.from || (layout.panes[drag.from]?.tabs.length ?? 0) > 1
    setZone((current) =>
      !allowed
        ? null
        : current?.paneId === paneId && current.side === side
          ? current
          : { paneId, side },
    )
  }

  const onDragEnd = ({ over }: DragEndEvent) => {
    const finished = drag
    const dropped = zone
    setDrag(null)
    setZone(null)
    setDropInRow(dropped === null)
    if (finished === null) return
    const { tab } = finished
    if (dropped !== null) {
      splitWithTab(strip, tab, dropped.paneId, dropped.side)
      return
    }
    const data = over?.data.current as { kind?: string } | undefined
    if (over === null || (data?.kind !== 'tab' && data?.kind !== 'strip')) return
    const to = holderOf(finished.items, tab)
    if (to === null) return
    let tabs = finished.items[to] ?? []
    const overTab = over.id as PaneTab
    if (data.kind === 'tab' && overTab !== tab && tabs.includes(overTab)) {
      tabs = arrayMove([...tabs], tabs.indexOf(tab), tabs.indexOf(overTab))
    }
    moveTab(strip, tab, to, tabs.indexOf(tab))
  }

  return (
    <FileEditProvider>
      <DndContext
        sensors={sensors}
        collisionDetection={collide}
        measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
        accessibility={dragAccessibility(t, tabName)}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDragMove={onDragMove}
        onDragEnd={onDragEnd}
        onDragCancel={() => {
          setDrag(null)
          setZone(null)
        }}
      >
        {/* Clipped rather than hidden, so that nothing scrolls it. */}
        <div
          ref={roomRef}
          className="relative min-h-0 flex-1 overflow-clip"
          data-testid="workspace"
        >
          {/* In the order the panes were made, so that none moves in the page as others come and go. */}
          {Object.entries(layout.panes).map(([paneId, pane]) => {
            const box = boxes.get(paneId)
            if (box === undefined) return null
            return (
              <PaneView
                key={paneId}
                strip={strip}
                paneId={paneId}
                box={box}
                tabs={tabsOf(paneId)}
                active={pane.active}
                focused={paneId === focused}
                split={split}
                folder={folder}
                filesShown={filesShown}
                drop={zone?.paneId === paneId ? zone.side : null}
              />
            )
          })}
          {dividers(layout).map((divider) => (
            <DividerHandle
              key={`${divider.path.join('/')}:${divider.index}`}
              strip={strip}
              layout={layout}
              divider={divider}
              roomRef={roomRef}
            />
          ))}
        </div>
        {createPortal(
          <>
            {drag !== null && (
              <div className="fixed inset-0 z-[998] cursor-grabbing [app-region:no-drag]" />
            )}
            <DragOverlay zIndex={999} dropAnimation={dropInRow ? defaultDropAnimation : null}>
              {drag === null ? null : <DraggedTab strip={strip} tab={drag.tab} split={split} />}
            </DragOverlay>
          </>,
          document.body,
        )}
      </DndContext>
    </FileEditProvider>
  )
}
