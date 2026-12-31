import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import type { PanelFolder } from '../../shared/files'
import { changeWidth, slide, stopSliding } from '../lib/card-slide'
import { useMessages } from '../lib/messages'
import { cn } from '../lib/utils'
import { panesLeast, useAppStore } from '../store/app-store'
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
  dragsToFullView,
  widthWithin,
  type ShownSides,
  type TreePlace,
} from '../store/row-sides'
import { ResizeHandle, type Hold } from './resize-handle'
import { Workspace } from './workspace'

/**
 * Whether the right side slides in or out beside the left one as `before`
 * gives way to `now`: full view ends at once.
 */
function sideSlides(before: ShownSides, now: ShownSides): boolean {
  return before.left && now.left && before.right !== now.right && !before.full
}

/**
 * What of the main area to draw, now that `now` is on screen: with the right
 * side until it has slid out; and what that is drawn in, for that and for how
 * it comes in. Only a change slides it: a row shows as it is at once.
 */
function useSlides(now: ShownSides): {
  drawn: ShownSides
  side: RefObject<HTMLDivElement | null>
} {
  const side = useRef<HTMLDivElement>(null)
  const [{ last, leaving }, setView] = useState<{ last: ShownSides; leaving: ShownSides | null }>({
    last: now,
    leaving: null,
  })
  if (last.left !== now.left || last.right !== now.right || last.full !== now.full) {
    setView({ last: now, leaving: sideSlides(last, now) && !now.right ? last : null })
  }

  const before = useRef<ShownSides>(now)
  const { left, right, full } = now
  useLayoutEffect(() => {
    const was = before.current
    const is = { left, right, full }
    before.current = is
    if (was.left === left && was.right === right) return
    const onOut = () => setView((view) => ({ ...view, leaving: null }))
    if (sideSlides(was, is)) slide(side.current, right, onOut)
    else stopSliding(side.current)
  }, [left, right, full])

  return { drawn: leaving ?? now, side }
}

/**
 * Has the panes go to the width they have beside the left side once that
 * changes with how narrow they can get, `least`: as the file tree in one of
 * them comes or goes.
 */
function useWidthChanges(panes: RefObject<HTMLElement | null>, least: number, beside: boolean) {
  const before = useRef(least)
  useLayoutEffect(() => {
    if (before.current === least) return
    before.current = least
    if (beside) changeWidth(panes.current, useRightSideStore.getState().room.width)
  }, [panes, least, beside])
}

/** How wide the panes are beside the left side, in CSS (see `panesWidths`): their share of the main area. */
function panesWidthStyle(share: number, least: number): string {
  const most = `(100cqw - ${LEFT_MIN_WIDTH + CARD_GAP}px)`
  return `clamp(min(${least}px, ${most}), ${share * 100}cqw, ${most})`
}

/**
 * The right side of the main area for a row of tabs: its panes (see
 * `Workspace`), each in a card of its own, one of them with the file tree of
 * the row's folder next to its file, `tree`. Beside the left side it is as
 * wide as the handle between them last made it, in proportion to the main
 * area, or as much wider as the tree needs (see `panesLeast`), and alone, as in
 * full view, it has all the room. Where the left side has that in full view,
 * the tabs alone stay (see `Workspace`), above it. Opened, it slides in from
 * the window's right edge, and closed, back out, while the terminals keep their
 * size. The buttons that close it and put it in full view are in the window's
 * top row (see `MainHeader`).
 */
export function RightSide({
  strip,
  folder,
  layout,
  shown,
  tree,
  held,
  onHeld,
}: {
  strip: string
  /** The folder of the row; `null` for the row of no folder, whose right side is all there is. */
  folder: PanelFolder | null
  layout: PaneLayout | null
  shown: ShownSides
  tree: TreePlace | null
  /** Whether the edge between the two sides is held. */
  held: boolean
  /** Told how wide the left side is as that edge is taken hold of, and `null` as it is let go of. */
  onHeld: (leftWidth: number | null) => void
}) {
  const t = useMessages()
  const share = useRightSideStore((state) => state.share)
  const files = useFilesStore((state) => state.layout)
  const least = useRightSideStore(({ mainWidth }) =>
    layout === null
      ? PANES_MIN_WIDTH
      : panesLeast(layout, folder === null ? null : files, mainWidth),
  )
  const panes = useRef<HTMLDivElement>(null)
  const { drawn, side } = useSlides(shown)
  useWidthChanges(panes, least, shown.left && shown.right)
  const beside = drawn.left && drawn.right
  if (!drawn.right && !drawn.full) return null

  /**
   * Takes hold of the edge between the two sides, which the panes follow.
   * Dragged far enough past the left side's narrowest width, they go into full
   * view, and out of it again on the way back; let go of there, they have the
   * width they had before once full view ends.
   */
  const hold = (): Hold | null => {
    const card = panes.current
    const room = rightRoom(least)
    if (card === null || room === null) return null
    const { setFullView } = useAppStore.getState()
    const kept = card.style.width
    let width: number | null = null
    let full = false
    stopSliding(card)
    onHeld(LEFT_MIN_WIDTH + room.range.max - room.panes)
    return {
      move(delta) {
        // With the keyboard, the user may have gone to another row by now.
        if (!card.isConnected) return
        const next = room.panes - delta
        // As far as it goes, with the Home key, the left side stays in sight.
        const isFull = delta !== -Infinity && dragsToFullView(next, room.range)
        if (isFull !== full) {
          full = isFull
          flushSync(() => setFullView(full, true))
        }
        if (full) return
        width = widthWithin(next, room.range)
        card.style.width = `${width}px`
      },
      end() {
        onHeld(null)
        if (full) {
          if (card.isConnected) setFullView(true)
          return
        }
        card.style.width = kept
        if (width !== null) setRightWidth(room, width)
      },
    }
  }

  const reset = () => {
    const from = panes.current?.getBoundingClientRect().width ?? 0
    flushSync(() => setRightShare(PANES_SHARE))
    changeWidth(panes.current, from)
  }

  return (
    <div
      ref={side}
      className={cn('relative flex min-h-0', drawn.left ? 'shrink-0' : 'min-w-0 flex-1')}
      data-right-side=""
      data-testid="right-side"
    >
      {(beside || held) && (
        <ResizeHandle
          axis="row"
          label={t.window.resizeRightPanel}
          value={(1 - share) * 100}
          hold={hold}
          reset={reset}
          // Dragged into full view, it stays until it is let go of, beside the panes.
          className={beside ? undefined : 'absolute inset-y-0 right-full'}
          testId="right-side-resize"
        />
      )}
      <div
        ref={panes}
        className={cn('flex min-w-0 flex-col', beside ? 'shrink-0' : 'flex-1')}
        style={{ width: beside ? panesWidthStyle(share, least) : undefined }}
        data-right-panes=""
      >
        <Workspace strip={strip} folder={folder} layout={layout} tree={tree} shown={drawn} />
      </div>
    </div>
  )
}
