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
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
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
  pageTab,
  rowFolder,
  shownLayout,
  terminalTabs,
  useAppStore,
} from '../store/app-store'
import { browserTabIds, useBrowserStore } from '../store/browser-store'
import { useFilesStore } from '../store/files-store'
import {
  browserTab,
  dividers,
  dropSide,
  focusedPane,
  isFileTab,
  movedDivider,
  nodeAt,
  paneBoxes,
  showsFile,
  tabTarget,
  type Box,
  type Divider,
  type Pane,
  type PaneLayout,
  type PaneTab,
  type Side,
} from '../store/pane-layout'
import { useRightSideStore } from '../store/right-side-store'
import { CARD_GAP, type ShownSides, type TreePlace } from '../store/row-sides'
import { tabKey, tabStrip } from '../store/session-order'
import { BrowserBody } from './browser/browser-pane'
import { FileBody, FileEditProvider } from './files/file-views'
import { PaneFileTree } from './files/pane-file-tree'
import { CARD_CLASS } from './main-card'
import { NewTabPage } from './new-tab-page'
import { ResizeHandle, type Hold } from './resize-handle'
import { SessionBody } from './session-body'
import { DraggedTab, PaneTabs } from './session-tabs'
import { ChangesPage } from './tasks/work-changes'
import { cardAnchor, FILE_TABS_MIN_WIDTH, TABS_MIN_WIDTH } from './window-row'

/** A share of the room, as a CSS length. */
function share(value: number): string {
  return `${value * 100}%`
}

/** Whether two shares of the room are the same, but for rounding. */
function near(a: number, b: number): boolean {
  return Math.abs(a - b) < 1e-6
}

/** What each of two panes keeps from the line they share, which makes the gap between their cards. */
const HALF_GAP = CARD_GAP / 2

/**
 * A stretch of the room, from the share `start` of it and `length` long, in
 * CSS: less half a gap at each end that is not the room's own.
 */
function stretch(start: number, length: number): { start: string; length: string } {
  const before = near(start, 0) ? 0 : HALF_GAP
  const after = near(start + length, 1) ? 0 : HALF_GAP
  return {
    start: `calc(${share(start)} + ${before}px)`,
    length: `calc(${share(length)} - ${before + after}px)`,
  }
}

/**
 * The layout of a row of tabs as it shows: the one the store keeps for it,
 * holding just the tabs open there (see `shownLayout`).
 */
export function useShownLayout(strip: string): PaneLayout | null {
  const raw = useAppStore((state) => state.layouts[strip])
  const sessions = useAppStore(useShallow((state) => terminalTabs(state.sessions, strip)))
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
 * What a pane shows of its tab: the tab's session, its file, its web page,
 * what its worktree changed, or for a new one, what can open in its place.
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

/** The file tree an event happened in, if it did in one. */
function treeAt({ target }: { target: EventTarget }): HTMLElement | null {
  return target instanceof Element ? target.closest<HTMLElement>('[data-file-tree]') : null
}

/**
 * A pane: its tabs, on the window's frame, and right below them the card of
 * the tab it shows, with the file tree at its right while that is in the pane.
 * Pressing anywhere in a pane the user is not in focuses it, and so does the
 * keyboard focus going into what it shows in another way, as by a right click,
 * the Tab key or files dropped on a terminal; but not in the tree while it is
 * out over the file, which it would put away. While a tab is dragged over its
 * body, a box shows the half of it a new pane would take, fading in and moving
 * from one half to another as VS Code's does. Where its tabs show alone
 * (`onlyTabs`), only pressing one of them goes to it.
 */
function PaneView({
  strip,
  paneId,
  box,
  tabs,
  pane,
  focused,
  alone,
  onlyTabs,
  folder,
  inWindowRow,
  tree,
  drop,
}: {
  strip: string
  paneId: string
  box: Box
  /** Its tabs as they show, while one is dragged among them too. */
  tabs: readonly PaneTab[]
  pane: Pane
  /** Whether the user is in it. */
  focused: boolean
  /** Whether nothing else shows beside it that the user can be in. */
  alone: boolean
  /** Whether its tabs show alone, without its card. */
  onlyTabs: boolean
  folder: PanelFolder | null
  /** Whether its tabs are in the window's top row. */
  inWindowRow: boolean
  tree: TreePlace | null
  drop: Side | null
}) {
  const focusPane = useAppStore((state) => state.focusPane)
  const selectTab = useAppStore((state) => state.selectTab)
  const { setNodeRef } = useDroppable({ id: `body:${paneId}`, data: { kind: 'body', paneId } })
  const { active } = pane
  const hasTree = tree?.paneId === paneId
  const across = stretch(box.x, box.width)
  const down = stretch(box.y, box.height)
  return (
    <div
      className="absolute flex min-h-0 flex-col"
      style={{ left: across.start, width: across.length, top: down.start, height: down.length }}
      onPointerDownCapture={(event) => {
        if (focused || onlyTabs || event.button !== 0) return
        if (event.target instanceof Element && event.target.closest('[data-pane-tab]')) return
        const pressed = treeAt(event)
        if (pressed === null) focusPane(strip, paneId)
        // The tree keeps the keyboard focus it takes.
        else if (pressed.dataset.fileTree === 'docked' && active !== null) {
          selectTab(strip, active, false)
        }
      }}
      data-testid="pane"
      data-pane-id={paneId}
      data-focused={focused}
    >
      <PaneTabs
        strip={strip}
        paneId={paneId}
        tabs={tabs}
        active={onlyTabs ? null : active}
        focused={alone || onlyTabs ? null : focused}
        folder={folder}
        inWindowRow={inWindowRow}
        atEnd={near(box.x + box.width, 1)}
        hasTree={hasTree}
      />
      {onlyTabs ? (
        // Where the card is otherwise, by which the tabs are placed.
        <div style={cardAnchor(paneId)} />
      ) : (
        <div
          className={cn(CARD_CLASS, 'flex min-h-0 flex-1 flex-col')}
          style={cardAnchor(paneId)}
          data-card=""
        >
          <div
            ref={setNodeRef}
            className="@container/pane relative flex min-h-0 flex-1"
            onFocus={(event) => {
              if (focused || active === null) return
              if (treeAt(event)?.dataset.fileTree === 'floating') return
              // Not in a menu or dialog of what it shows, which is elsewhere in the page.
              if (event.currentTarget.contains(event.target)) selectTab(strip, active, false)
            }}
            data-testid="pane-body"
          >
            <div className="relative flex min-w-0 flex-1 flex-col">
              {active !== null && (
                <PaneBody strip={strip} paneId={paneId} tab={active} focused={focused} />
              )}
            </div>
            {folder !== null && (
              <PaneFileTree
                folder={folder}
                form={!hasTree ? null : tree.docked ? 'docked' : 'floating'}
                file={showsFile(pane)}
                elsewhere={tree !== null && !hasTree}
              />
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
      )}
    </div>
  )
}

/**
 * The handle in the gap between two neighbors in a split (see `ResizeHandle`):
 * it resizes them, each keeping at least room for a few tabs and a few lines,
 * and at first they share the split's room evenly.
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
  const { path, index, axis, box, position } = divider
  const across = axis === 'row'
  const along = across ? stretch(box.y, box.height) : stretch(box.x, box.width)
  const start = `calc(${share(position)} - ${HALF_GAP}px)`

  const hold = (): Hold | null => {
    const split = nodeAt(layout.root, path)
    const room = roomRef.current?.getBoundingClientRect()
    if (split?.kind !== 'split' || room === undefined) return null
    const { width, height } = room
    return {
      move(delta) {
        const { sizes } = split
        const next = movedDivider(
          layout,
          path,
          index,
          sizes,
          delta,
          { width, height },
          PANE_MIN_SIZE,
        )
        if (next !== null) resizePanes(strip, path, next)
      },
      end() {},
    }
  }

  return (
    <ResizeHandle
      axis={axis}
      label={t.tabs.resizePanes}
      value={position * 100}
      hold={hold}
      reset={() => equalizePanes(strip, path)}
      className="absolute"
      style={
        across
          ? { left: start, top: along.start, height: along.length }
          : { top: start, left: along.start, width: along.length }
      }
      testId="pane-divider"
    />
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
 * Whether the tabs of the panes at the top of the room are in the window's top
 * row: unless what that has at its two ends, as the project's name while the
 * sidebar is closed, and in full view (`full`) the session, leaves one of them
 * too little of it.
 */
function useWindowRow(
  roomRef: RefObject<HTMLDivElement | null>,
  layout: PaneLayout | null,
  boxes: ReadonlyMap<string, Box>,
  full: boolean,
): boolean {
  const [fits, setFits] = useState(true)
  // From where to where the panes at the top go, and what their tabs need.
  const stretches = JSON.stringify(
    [...boxes]
      .filter(([, box]) => near(box.y, 0))
      .map(([paneId, box]) => [
        box.x,
        box.x + box.width,
        layout?.panes[paneId]?.tabs.some(isFileTab) === true ? FILE_TABS_MIN_WIDTH : TABS_MIN_WIDTH,
      ]),
  )
  useLayoutEffect(() => {
    const room = roomRef.current
    const start = document.querySelector(
      full ? '[data-full-view-start]' : '[data-window-row-start]',
    )
    const end = document.querySelector('[data-window-row-end]')
    const main = room?.closest('[data-main-area]')
    if (room === null || start === null || end === null || main == null) return
    const measure = () => {
      // Where the room is once it has slid in: it ends where the main area does.
      const { width } = room.getBoundingClientRect()
      const left = main.getBoundingClientRect().right - width
      const from = start.getBoundingClientRect().right
      const to = end.getBoundingClientRect().left
      const places = JSON.parse(stretches) as [number, number, number][]
      setFits(
        places.every(
          ([a, b, least]) =>
            Math.min(left + b * width, to) - Math.max(left + a * width, from) >= least,
        ),
      )
    }
    measure()
    const observer = new ResizeObserver(measure)
    for (const part of [room, start, end]) observer.observe(part)
    return () => observer.disconnect()
  }, [roomRef, stretches, full])
  return fits
}

/**
 * The panes of a row of tabs, on the main area's right side: each where its
 * layout puts it, with a handle in the gap between two of them that resizes
 * them. A pane keeps its place in the page as panes are split off it or
 * removed, so the terminal it shows stays as it is. While a pane is zoomed, it
 * alone shows. While the left side has all the room in full view, the tabs of
 * the panes at the top show alone, where they are otherwise, none of them as
 * the current one. Without a layout, as while the side slides out once its last
 * tab closed, there is one blank card. A tab dragged within a row of tabs moves
 * there, the others making room; dragged to another pane's row, it moves
 * there; dropped anywhere on a pane's body, it goes into a new pane split
 * off the side nearest to the pointer, as in Ghostty (see `dropSide`). The
 * dragged tab follows the pointer, and while it is dragged, the pointer
 * shows a grab wherever it is, and no part of the window drags the window.
 */
export function Workspace({
  strip,
  folder,
  layout,
  tree,
  shown,
}: {
  strip: string
  /** The folder of the row; `null` for the row of no folder. */
  folder: PanelFolder | null
  layout: PaneLayout | null
  /** Where the folder's file tree is. */
  tree: TreePlace | null
  /** Which of the main area's sides show. */
  shown: ShownSides
}) {
  const t = useMessages()
  // Whether the user is on this side.
  const here = useAppStore((state) => pageTab(state, state.currentPage) !== null)
  const moveTab = useAppStore((state) => state.moveTab)
  const splitWithTab = useAppStore((state) => state.splitWithTab)
  const roomRef = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [zone, setZone] = useState<{ paneId: string; side: Side } | null>(null)
  // Whether the tab dropped last went into a row of tabs, where it slides into place.
  const [dropInRow, setDropInRow] = useState(true)
  // A press that moves the pointer less than 6px is a click.
  const sensors = useSensors(useSensor(DragSensor, { activationConstraint: { distance: 6 } }))

  // Its size, by which a pane has room for the file tree or not, and which
  // moving a divider with the keyboard needs.
  const takeRoom = useCallback((room: HTMLDivElement) => {
    roomRef.current = room
    const measure = () => {
      const { width, height } = room.getBoundingClientRect()
      useRightSideStore.setState({ room: { width, height } })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(room)
    return () => {
      observer.disconnect()
      roomRef.current = null
    }
  }, [])

  const boxes = useMemo(
    () => (layout === null ? new Map<string, Box>() : paneBoxes(layout)),
    [layout],
  )
  const inWindowRow = useWindowRow(roomRef, layout, boxes, shown.full)

  if (layout === null)
    return <div ref={takeRoom} className={cn(CARD_CLASS, 'flex-1')} data-card="" />
  const onlyTabs = !shown.right
  const alone = boxes.size === 1 && !shown.left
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
        <div
          ref={takeRoom}
          className={cn('relative', !onlyTabs ? 'min-h-0 flex-1' : inWindowRow ? 'h-0' : 'h-8.5')}
          data-testid="workspace"
        >
          {/* In the order the panes were made, so that none moves in the page as others come and go. */}
          {Object.entries(layout.panes).map(([paneId, pane]) => {
            const box = boxes.get(paneId)
            if (box === undefined) return null
            const atTop = near(box.y, 0)
            if (onlyTabs && !atTop) return null
            return (
              <PaneView
                key={paneId}
                strip={strip}
                paneId={paneId}
                box={onlyTabs ? { ...box, height: 1 } : box}
                tabs={tabsOf(paneId)}
                pane={pane}
                focused={here && paneId === focused}
                alone={alone}
                onlyTabs={onlyTabs}
                folder={folder}
                inWindowRow={inWindowRow && atTop}
                tree={tree}
                drop={zone?.paneId === paneId ? zone.side : null}
              />
            )
          })}
          {!onlyTabs &&
            dividers(layout).map((divider) => (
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
              {drag === null ? null : <DraggedTab strip={strip} tab={drag.tab} alone={alone} />}
            </DragOverlay>
          </>,
          document.body,
        )}
      </DndContext>
    </FileEditProvider>
  )
}
