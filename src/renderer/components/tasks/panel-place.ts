/** A box on the Tasks page, from the page's top left corner. */
export interface Box {
  left: number
  top: number
  width: number
  height: number
}

/** The edge of an issue's panel around its row's, as a select's list's around its item. */
export const PANEL_PAD = 6
/** The room the panel leaves at the page's sides and bottom. */
export const EDGE = 8
/** The least height of a panel with its agent's side; one opened low on the page moves up for it. */
const AGENT_HEIGHT = 560
/** The least width of the agent's side; on a narrower page, the issue's side makes room for it. */
const AGENT_WIDTH = 420
/** The most the issue's side takes of a page where it makes room for the agent's. */
const ISSUE_WIDTH = 400

/** Where an issue's panel goes on the Tasks page. */
export interface PanelPlace {
  left: number
  top: number
  width: number
  /**
   * How high it can be, from its top to the page's bottom edge: its height
   * with its agent's side, the most its contents can take without.
   */
  room: number
  /** The width of its agent's side; 0 without one. */
  agentWidth: number
}

/**
 * Where the panel of an issue goes on the Tasks page, opened from the
 * issue's row (`row`, on a page of `page`'s size): over the row, its edge
 * `PANEL_PAD` around the row's, so that the issue's title is where the
 * row's is. With its agent's side (`agent`), it reaches to the page's left
 * side, the agent's side over what lies left of the row, or on a page with
 * too little room there, across the whole page; and it is as high as the
 * page has room for below the row, at least `AGENT_HEIGHT`. Without, it is as
 * high as its contents, which `measure` gives for its width and a most
 * height. One that the page has no room for below the row moves up, no
 * higher than `ceiling`, where the page's top row ends.
 */
export function panelPlace(
  row: Box,
  page: { width: number; height: number },
  ceiling: number,
  agent: boolean,
  measure: (width: number, most: number) => number,
): PanelPlace {
  const bottom = page.height - EDGE
  let left = row.left - PANEL_PAD
  let right = row.left + row.width + PANEL_PAD
  let agentWidth = 0
  if (agent) {
    left = EDGE
    agentWidth = row.left - PANEL_PAD - left
    if (agentWidth < AGENT_WIDTH) {
      right = page.width - EDGE
      agentWidth = right - left - Math.min(ISSUE_WIDTH, (right - left) / 2)
    }
  }
  const width = right - left
  const below = Math.max(ceiling, row.top - PANEL_PAD)
  const height = agent ? Math.min(AGENT_HEIGHT, bottom - ceiling) : measure(width, bottom - ceiling)
  const top = Math.max(ceiling, Math.min(below, bottom - height))
  return { left, top, width, room: bottom - top, agentWidth }
}
