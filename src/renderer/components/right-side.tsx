import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { FILE_TREE_WIDTH, draggedTreeWidth } from '../../shared/file-panel'
import type { PanelFolder } from '../../shared/files'
import { useMessages } from '../lib/messages'
import { SPRING } from '../lib/spring'
import { cn } from '../lib/utils'
import { lastWorkspaceRoom, panesLeast } from '../store/app-store'
import { useFilesStore } from '../store/files-store'
import type { PaneLayout } from '../store/pane-layout'
import {
  rightRoom,
  setRightShare,
  setRightWidth,
  useRightSideStore,
} from '../store/right-side-store'
import {
  CARD_GAP,
  LEFT_MIN_WIDTH,
  PANES_MIN_WIDTH,
  PANES_SHARE,
  widthWithin,
} from '../store/row-sides'
import { FilePanel, FilePanelToggle } from './files/file-panel'
import { RightSideToggle } from './left-side'
import { ResizeHandle, WidthBubble, type Hold } from './resize-handle'
import { reducedMotion } from './tasks/fly'
import { Workspace } from './workspace'

/** What of the main area is on screen: its left side, its right one, and what is in that. */
interface Shown {
  left: boolean
  right: boolean
  panes: boolean
  tree: boolean
}

/** Whether the right side slides in or out beside the left one as `before` gives way to `now`. */
function sideSlides(before: Shown, now: Shown): boolean {
  return before.left && now.left && before.right !== now.right
}

/** Whether the file tree does beside the panes. */
function treeSlides(before: Shown, now: Shown): boolean {
  return (
    before.left === now.left &&
    before.right &&
    now.right &&
    before.panes &&
    now.panes &&
    before.tree !== now.tree
  )
}

/** Slides a card in from the window's right edge, or out past it, from where it is if it slides already. */
function slide(card: HTMLElement | null, into: boolean, onOut: () => void): void {
  if (card === null) return
  const sliding = card.getAnimations()
  const width = card.getBoundingClientRect().width
  const from =
    sliding.length > 0 || card.style.marginRight !== ''
      ? Number.parseFloat(getComputedStyle(card).marginRight)
      : into
        ? -width
        : 0
  const to = into ? 0 : -width
  stopSliding(card)
  const animation = card.animate(
    [{ marginRight: `${from}px` }, { marginRight: `${to}px` }],
    reducedMotion() ? { duration: 0 } : SPRING,
  )
  animation.onfinish = () => {
    if (into) return
    // Out of sight until it leaves the page, not back in place for a frame.
    card.style.marginRight = `${to}px`
    onOut()
  }
}

function stopSliding(card: HTMLElement | null): void {
  if (card === null) return
  for (const animation of card.getAnimations()) animation.cancel()
  card.style.removeProperty('margin-right')
}

/** Has a card go from the width it had, `from`, to the one it has now. */
function changeWidth(card: HTMLElement | null, from: number): void {
  if (card === null || reducedMotion()) return
  for (const animation of card.getAnimations()) animation.cancel()
  const to = card.getBoundingClientRect().width
  if (Math.abs(to - from) < 0.5) return
  card.animate([{ width: `${from}px` }, { width: `${to}px` }], SPRING)
}

/**
 * What of the main area to draw, now that `now` is on screen: with the right
 * side, or its file tree alone, until it has slid out; and what they are
 * drawn in, for that and for how they come in. Only a change slides them: a
 * row shows as it is at once.
 */
function useSlides(now: Shown): {
  drawn: Shown
  side: RefObject<HTMLDivElement | null>
  panes: RefObject<HTMLDivElement | null>
  tree: RefObject<HTMLDivElement | null>
} {
  const side = useRef<HTMLDivElement>(null)
  const panes = useRef<HTMLDivElement>(null)
  const tree = useRef<HTMLDivElement>(null)
  const [{ last, leaving }, setView] = useState<{ last: Shown; leaving: Shown | null }>({
    last: now,
    leaving: null,
  })
  const keys = ['left', 'right', 'panes', 'tree'] as const
  if (keys.some((key) => last[key] !== now[key])) {
    setView({
      last: now,
      leaving:
        sideSlides(last, now) && !now.right
          ? last
          : treeSlides(last, now) && !now.tree
            ? { ...now, tree: true }
            : null,
    })
  }
  const drawn = leaving ?? now

  const before = useRef(now)
  const { left: isLeft, right: isRight, panes: hasPanes, tree: hasTree } = now
  useLayoutEffect(() => {
    const was = before.current
    const is = { left: isLeft, right: isRight, panes: hasPanes, tree: hasTree }
    before.current = is
    const onOut = () => setView((view) => ({ ...view, leaving: null }))
    if (sideSlides(was, is)) slide(side.current, is.right, onOut)
    else if (treeSlides(was, is)) {
      slide(tree.current, is.tree, onOut)
      if (is.left) changeWidth(panes.current, lastWorkspaceRoom().width)
    } else for (const card of [side.current, panes.current, tree.current]) stopSliding(card)
  }, [isLeft, isRight, hasPanes, hasTree])

  return { drawn, side, panes, tree }
}

function widthOf(card: RefObject<HTMLElement | null>): number {
  return card.current?.getBoundingClientRect().width ?? 0
}

/** Writes a width in the bubble that tells it. */
function say(bubble: RefObject<HTMLSpanElement | null>, width: number): void {
  if (bubble.current !== null) bubble.current.textContent = `${Math.round(width)}px`
}

/** How wide the file tree is, in CSS: as it was resized, or as much as what is beside it leaves it. */
function treeWidthStyle(width: number, { left, panes }: Shown): string {
  const beside = (left ? LEFT_MIN_WIDTH + CARD_GAP : 0) + (panes ? PANES_MIN_WIDTH + CARD_GAP : 0)
  return `min(${width}px, max(min(${FILE_TREE_WIDTH.min}px, 50cqw), 100cqw - ${beside}px))`
}

/** How wide the panes are beside the left side, in CSS (see `panesWidths`): their share of the main area. */
function panesWidthStyle(share: number, least: number, tree: string | null): string {
  const beside = tree === null ? '' : ` - ${CARD_GAP}px - ${tree}`
  const most = `(100cqw - ${LEFT_MIN_WIDTH + CARD_GAP}px${beside})`
  return `clamp(min(${least}px, ${most}), ${share * 100}cqw, ${most})`
}

/**
 * The right side of the main area for a row of tabs: its panes (see
 * `Workspace`), and at their end the file tree of its folder, while they show
 * (`shown`), each in cards of their own. Beside the left side it is as wide as
 * the handle between them last made it, in proportion to the main area, and
 * alone it has all the room. Opened, it slides in from the window's right
 * edge, as the file tree does beside the panes, and closed, back out, while
 * the terminals keep their size. The button that shows the file tree is at its
 * top right, and while the left side does not show, so is the one that closes
 * all of it.
 */
export function RightSide({
  strip,
  folder,
  layout,
  shown,
}: {
  strip: string
  /** The folder of the row; `null` for the row of no folder, whose right side is all there is. */
  folder: PanelFolder | null
  layout: PaneLayout | null
  shown: Shown
}) {
  const t = useMessages()
  const share = useRightSideStore((state) => state.share)
  const treeWidth = useFilesStore((state) => state.layout.treeWidth)
  const { drawn, side, panes, tree } = useSlides(shown)
  const panesBubble = useRef<HTMLSpanElement>(null)
  const treeBubble = useRef<HTMLSpanElement>(null)
  const [held, setHeld] = useState<'panes' | 'tree' | null>(null)
  if (!drawn.right) return null

  const least = layout === null ? PANES_MIN_WIDTH : panesLeast(layout)
  // Sliding out alone, the tree no longer takes any of their room.
  const hasTree = shown.right ? shown.tree : drawn.tree
  const treeStyle = treeWidthStyle(treeWidth, drawn)
  const panesStyle = panesWidthStyle(share, least, hasTree ? treeStyle : null)
  /** Where the tree's edge is, from as far left as it goes to as far right, in percent. */
  const treeValue =
    (100 * (FILE_TREE_WIDTH.max - treeWidth)) / (FILE_TREE_WIDTH.max - FILE_TREE_WIDTH.min)

  /** Takes hold of the edge between the two sides, which the panes follow. */
  const holdPanes = (): Hold | null => {
    const card = panes.current
    const room = rightRoom(least)
    if (card === null || room === null) return null
    const kept = card.style.width
    let width: number | null = null
    stopSliding(card)
    say(panesBubble, room.panes)
    setHeld('panes')
    return {
      move(delta) {
        width = widthWithin(room.panes - delta, room.range)
        card.style.width = `${width}px`
        say(panesBubble, width)
      },
      end() {
        setHeld(null)
        card.style.width = kept
        if (width !== null) setRightWidth(room, width)
      },
    }
  }

  /**
   * Takes hold of the file tree's left edge, which the tree follows, and the
   * panes where they are left of it. Dragged past half its narrowest width,
   * it hides, as the sidebar does, and is back as wide as it was.
   */
  const holdTree = (): Hold | null => {
    const start = widthOf(tree) - (drawn.panes ? CARD_GAP : 0)
    const room = drawn.left && drawn.panes ? rightRoom(least) : null
    const main = tree.current?.closest('[data-main-area]')?.getBoundingClientRect().width ?? 0
    if (start <= 0) return null
    const most =
      room !== null
        ? start + room.panes - room.range.min
        : main - CARD_GAP - (drawn.left ? LEFT_MIN_WIDTH : least)
    const files = useFilesStore.getState()
    const card = () => tree.current?.querySelector<HTMLElement>('[data-file-panel]') ?? null
    const kept = { tree: card()?.style.width ?? '', panes: panes.current?.style.width ?? '' }
    let width: number | null = null
    let hidden = false
    /** Has the tree `next` wide; the panes left of it make up for it. */
    const show = (next: number) => {
      const own = card()
      if (own !== null) own.style.width = `${next}px`
      if (room !== null && panes.current !== null) {
        panes.current.style.width = `${room.panes + start - next}px`
      }
      say(treeBubble, next)
    }
    const restore = () => {
      const own = card()
      if (own !== null) own.style.width = kept.tree
      if (room !== null && panes.current !== null) panes.current.style.width = kept.panes
    }
    stopSliding(panes.current)
    say(treeBubble, start)
    setHeld('tree')
    return {
      move(delta) {
        // As far as it goes, with the End key, it stays in sight.
        const next =
          delta === Infinity ? FILE_TREE_WIDTH.min : draggedTreeWidth(start - delta, most)
        if (next === null) {
          if (hidden) return
          hidden = true
          restore()
          files.setPanelOpen(false)
          return
        }
        if (hidden) {
          hidden = false
          flushSync(() => files.setPanelOpen(true))
        }
        width = next
        show(next)
      },
      end() {
        setHeld(null)
        restore()
        if (hidden || width === null) return
        files.setTreeWidth(width)
        if (room !== null) setRightShare((room.panes + start - width) / room.width)
      },
    }
  }

  /** Makes a change to the widths of the panes and the tree, which they then go to as they slide. */
  const settle = (change: () => void) => {
    const own = tree.current?.querySelector<HTMLElement>('[data-file-panel]') ?? null
    const from = { panes: widthOf(panes), tree: own?.getBoundingClientRect().width ?? 0 }
    flushSync(change)
    changeWidth(panes.current, from.panes)
    changeWidth(own, from.tree)
  }

  const resetPanes = () => settle(() => setRightShare(PANES_SHARE))
  const resetTree = () => {
    const room = drawn.left && drawn.panes ? rightRoom(least) : null
    const start = widthOf(tree) - CARD_GAP
    settle(() => {
      useFilesStore.getState().setTreeWidth(FILE_TREE_WIDTH.default)
      if (room === null) return
      setRightShare((room.panes + start - FILE_TREE_WIDTH.default) / room.width)
    })
  }

  return (
    <div
      ref={side}
      className={cn('relative flex min-h-0', drawn.left ? 'shrink-0' : 'min-w-0 flex-1')}
      data-right-side=""
      data-testid="right-side"
    >
      {drawn.left && (
        <ResizeHandle
          axis="row"
          label={drawn.panes ? t.window.resizeRightPanel : t.files.resizePanel}
          value={drawn.panes ? (1 - share) * 100 : treeValue}
          hold={drawn.panes ? holdPanes : holdTree}
          reset={drawn.panes ? resetPanes : resetTree}
          testId="right-side-resize"
        />
      )}
      {drawn.panes && (
        <div
          ref={panes}
          className={cn('relative flex min-w-0 flex-col', drawn.left ? 'shrink-0' : 'flex-1')}
          style={{ width: drawn.left ? panesStyle : undefined }}
          data-right-panes=""
        >
          <Workspace
            strip={strip}
            folder={folder}
            layout={layout}
            besideLeft={drawn.left}
            buttons={folder === null || drawn.tree ? 0 : drawn.left ? 1 : 2}
          />
          <WidthBubble ref={panesBubble} shown={held === 'panes'} />
        </div>
      )}
      {folder !== null && drawn.tree && (
        <div
          ref={tree}
          className={cn('flex min-w-0', drawn.left || drawn.panes ? 'shrink-0' : 'flex-1')}
          data-file-tree=""
        >
          {drawn.panes && (
            <ResizeHandle
              axis="row"
              label={t.files.resizePanel}
              value={treeValue}
              hold={holdTree}
              reset={resetTree}
              testId="file-panel-resize"
            />
          )}
          <FilePanel
            folder={folder}
            width={drawn.left || drawn.panes ? treeStyle : undefined}
            buttons={drawn.left ? 1 : 2}
          >
            <WidthBubble ref={treeBubble} shown={held === 'tree'} />
          </FilePanel>
        </div>
      )}
      {folder !== null && (
        <div className="absolute top-0 right-3 z-20 flex h-13 items-center gap-1 [app-region:no-drag]">
          {!drawn.left && <RightSideToggle shown />}
          <FilePanelToggle />
        </div>
      )}
    </div>
  )
}
