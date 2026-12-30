import { create } from 'zustand'
import type { Size } from './pane-layout'
import { PANES_SHARE, panesWidths, widthWithin, type WidthRange } from './row-sides'

/** Where the window keeps how much of the main area the panes on the right take. */
const KEPT_AS = 'hoot.right-side.share'

/** The share kept, or the one they have until they are resized. */
function keptShare(): number {
  const kept = Number.parseFloat(localStorage.getItem(KEPT_AS) ?? '')
  return kept > 0 && kept < 1 ? kept : PANES_SHARE
}

interface RightSideState {
  /**
   * How wide the panes on the main area's right side are, the same in every
   * row: as a share of the main area's width, so that they stay in proportion
   * as the window is resized. The window keeps it.
   */
  share: number
  /** How wide the main area is, in CSS pixels, as it was laid out last; 0 before that. */
  mainWidth: number
  /** The room of all the panes together, as it was laid out last. */
  room: Size
}

export const useRightSideStore = create<RightSideState>()(() => ({
  share: keptShare(),
  mainWidth: 0,
  room: { width: 0, height: 0 },
}))

export function setRightShare(share: number): void {
  useRightSideStore.setState({ share })
  localStorage.setItem(KEPT_AS, String(share))
}

/** How wide the panes on the right are on screen, how wide they can be, and the main area they are in. */
export interface RightRoom {
  width: number
  panes: number
  range: WidthRange
}

const widthOf = (selector: string): number =>
  document.querySelector(selector)?.getBoundingClientRect().width ?? 0

/** The room of the panes on the right, which need at least `least` CSS pixels; `null` while they do not show. */
export function rightRoom(least: number): RightRoom | null {
  const width = widthOf('[data-main-area]')
  const panes = widthOf('[data-right-panes]')
  if (width === 0 || panes === 0) return null
  return { width, panes, range: panesWidths(width, least) }
}

/** Gives the panes on the right a width in CSS pixels, as far as they can have it, for good. */
export function setRightWidth({ width, range }: RightRoom, panes: number): void {
  setRightShare(widthWithin(panes, range) / width)
}

/**
 * Has the panes on the right keep the width they have on screen for good, where
 * the file tree in one of them made them wider than their share.
 */
export function keepRightWidth(): void {
  const { share, mainWidth, room } = useRightSideStore.getState()
  // Without the left side beside them, they have all the room.
  const isBesideLeft = room.width <= panesWidths(mainWidth).max + 0.5
  if (isBesideLeft && room.width > share * mainWidth + 0.5) setRightShare(room.width / mainWidth)
}

/** Moves the edge between the main area's two sides `delta` CSS pixels to the right. */
export function moveRightEdge(delta: number, least: number): void {
  const room = rightRoom(least)
  if (room !== null) setRightWidth(room, room.panes - delta)
}
