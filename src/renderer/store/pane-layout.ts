/**
 * How the tabs of a row (see `tabStrip`) are laid out in the panes of the main
 * area's right side: a tree whose leaves are panes and whose other nodes,
 * splits, lay their children out side by side (`row`) or one above the other
 * (`column`), each child taking its share of the split's room. A pane holds
 * tabs, Terminal sessions' and files' alike, and shows one of them. The
 * functions here return a new layout and leave the one they are given as it
 * is; they return the same layout when nothing changes.
 */

/**
 * A tab: a Terminal session's, by its tab key (see `tabKey`), a file's, by the
 * key of its folder (see `folderKey`) and its path there, a web page's, by its
 * browser tab's id (see `browser-store.ts`), that of what the row's worktree
 * changed, or a new tab's, by its page's id. The last two also name the root of
 * the row's project, and are open for as long as they have their tab.
 */
export type PaneTab =
  | `session:${string}`
  | `file:${string}`
  | `browser:${string}`
  | `changes:${string}`
  | `new-tab:${string}`

export function sessionTab(key: string): PaneTab {
  return `session:${key}`
}

export function fileTab(folder: string, path: string): PaneTab {
  return `file:${folder}\0${path}`
}

export function browserTab(id: string): PaneTab {
  return `browser:${id}`
}

export function changesTab(projectRoot: string): PaneTab {
  return `changes:${projectRoot}`
}

export function newTabTab(id: string, projectRoot: string): PaneTab {
  return `new-tab:${id}\0${projectRoot}`
}

/** What a tab stands for. */
export type TabTarget =
  | { kind: 'session'; key: string }
  | { kind: 'file'; folder: string; path: string }
  | { kind: 'browser'; id: string }
  | { kind: 'changes'; projectRoot: string }
  | { kind: 'new-tab'; id: string; projectRoot: string }

export function tabTarget(tab: PaneTab): TabTarget {
  if (tab.startsWith('session:')) return { kind: 'session', key: tab.slice('session:'.length) }
  if (tab.startsWith('browser:')) return { kind: 'browser', id: tab.slice('browser:'.length) }
  if (tab.startsWith('changes:')) {
    return { kind: 'changes', projectRoot: tab.slice('changes:'.length) }
  }
  if (tab.startsWith('new-tab:')) {
    const [id, projectRoot] = tab.slice('new-tab:'.length).split('\0') as [string, string]
    return { kind: 'new-tab', id, projectRoot }
  }
  const [folder, path] = tab.slice('file:'.length).split('\0') as [string, string]
  return { kind: 'file', folder, path }
}

export interface Pane {
  readonly tabs: readonly PaneTab[]
  /** The tab it shows: `null` only while it has none. */
  readonly active: PaneTab | null
}

/** How a split lays out its children: side by side, or one above the other. */
export type SplitAxis = 'row' | 'column'

export interface PaneNode {
  readonly kind: 'pane'
  readonly id: string
}

export interface SplitNode {
  readonly kind: 'split'
  readonly axis: SplitAxis
  readonly children: readonly LayoutNode[]
  /** Each child's share of the split's room, adding up to 1. */
  readonly sizes: readonly number[]
}

export type LayoutNode = PaneNode | SplitNode

export interface PaneLayout {
  readonly root: LayoutNode
  readonly panes: Readonly<Record<string, Pane>>
  /** The panes, the one focused last first: that one is the focused pane. */
  readonly recent: readonly string[]
  /** The pane that takes all the room while the others hide, if one does. */
  readonly zoomed: string | null
  /** The pane the file tree was in last, once it was in one (see `treePanes`). */
  readonly tree?: string
}

/** A side of a pane, where a pane split off it goes. */
export type Side = 'left' | 'right' | 'top' | 'bottom'

/** A part of a split by the path to it: the index of each child on the way from the root. */
export type NodePath = readonly number[]

/** A box in a layout's room: from its left and top, as shares of the room's width and height. */
export interface Box {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/** A size in CSS pixels. */
export interface Size {
  readonly width: number
  readonly height: number
}

/** A layout of one pane with no tabs. */
export function newLayout(paneId: string): PaneLayout {
  return {
    root: { kind: 'pane', id: paneId },
    panes: { [paneId]: { tabs: [], active: null } },
    recent: [paneId],
    zoomed: null,
  }
}

/** The focused pane. */
export function focusedPane(layout: PaneLayout): string {
  return layout.recent[0]!
}

/** The pane that holds `tab`, or `null` when none does. */
export function paneOf(layout: PaneLayout, tab: PaneTab): string | null {
  for (const [id, pane] of Object.entries(layout.panes)) {
    if (pane.tabs.includes(tab)) return id
  }
  return null
}

/** The panes in the order they read: left to right, top to bottom. */
export function paneOrder(layout: PaneLayout): string[] {
  const ids: string[] = []
  const visit = (node: LayoutNode) => {
    if (node.kind === 'pane') ids.push(node.id)
    else for (const child of node.children) visit(child)
  }
  visit(layout.root)
  return ids
}

/** Every tab, pane by pane in the order the panes read, each pane's in its order. */
export function layoutTabs(layout: PaneLayout): PaneTab[] {
  return paneOrder(layout).flatMap((id) => layout.panes[id]?.tabs ?? [])
}

/** `id` first, then the others in the order they were. */
function withFirst(recent: readonly string[], id: string): readonly string[] {
  return recent[0] === id ? recent : [id, ...recent.filter((other) => other !== id)]
}

/** Focuses a pane; it stops another pane's zoom. */
export function focusPane(layout: PaneLayout, paneId: string): PaneLayout {
  if (layout.panes[paneId] === undefined) return layout
  const zoomed = layout.zoomed === paneId ? paneId : null
  if (layout.recent[0] === paneId && layout.zoomed === zoomed) return layout
  return { ...layout, recent: withFirst(layout.recent, paneId), zoomed }
}

/** Shows a tab in its pane, and focuses the pane; the same layout when no pane holds it. */
export function activateTab(layout: PaneLayout, tab: PaneTab): PaneLayout {
  const paneId = paneOf(layout, tab)
  if (paneId === null) return layout
  const pane = layout.panes[paneId]!
  const focused = focusPane(layout, paneId)
  if (pane.active === tab) return focused
  return { ...focused, panes: { ...focused.panes, [paneId]: { ...pane, active: tab } } }
}

/**
 * Takes `tab` out of its pane, which then shows the tab after it there, or
 * else the one before. A pane left without tabs leaves the layout, unless
 * it is `keep` or the only one.
 */
export function removeTab(
  layout: PaneLayout,
  tab: PaneTab,
  keep: string | null = null,
): PaneLayout {
  const paneId = paneOf(layout, tab)
  if (paneId === null) return layout
  const pane = layout.panes[paneId]!
  const index = pane.tabs.indexOf(tab)
  const tabs = pane.tabs.filter((candidate) => candidate !== tab)
  const active =
    pane.active === tab ? (tabs[Math.min(index, tabs.length - 1)] ?? null) : pane.active
  const changed = { ...layout, panes: { ...layout.panes, [paneId]: { tabs, active } } }
  return tabs.length === 0 && paneId !== keep ? removePane(changed, paneId) : changed
}

/** The tabs of a pane that close together from one of them: the others, those right of it, or all. */
export type TabRange = 'others' | 'right' | 'all'

/**
 * The tabs of the pane of `tab` that `range` names, in the order they close:
 * the one the pane shows comes last, so that none of the others shows for a
 * moment in its place.
 */
export function tabsInRange(layout: PaneLayout, tab: PaneTab, range: TabRange): PaneTab[] {
  const paneId = paneOf(layout, tab)
  if (paneId === null) return []
  const { tabs, active } = layout.panes[paneId]!
  const named = tabs.filter(
    (candidate, index) =>
      range === 'all' || (range === 'others' ? candidate !== tab : index > tabs.indexOf(tab)),
  )
  return named.toSorted((one, other) => Number(one === active) - Number(other === active))
}

/**
 * Gives tabs other names where they are, as a file's once it is renamed:
 * `renamed` gives a tab's new name, or the tab itself to keep it. The same
 * layout when no tab changes.
 */
export function renameTabs(layout: PaneLayout, renamed: (tab: PaneTab) => PaneTab): PaneLayout {
  let changed = false
  const panes: Record<string, Pane> = {}
  for (const [id, pane] of Object.entries(layout.panes)) {
    const tabs = pane.tabs.map(renamed)
    const active = pane.active === null ? null : renamed(pane.active)
    if (active === pane.active && tabs.every((tab, index) => tab === pane.tabs[index])) {
      panes[id] = pane
      continue
    }
    changed = true
    panes[id] = { tabs, active }
  }
  return changed ? { ...layout, panes } : layout
}

/**
 * Puts `tab` in pane `paneId` at `index` (at its end without one), taking it
 * out of the pane it was in first: `index` counts the pane's tabs without it.
 * There it is shown, and its pane focused, when `activate`. A pane it leaves
 * without tabs leaves the layout.
 */
export function placeTab(
  layout: PaneLayout,
  tab: PaneTab,
  paneId: string,
  index?: number,
  activate = true,
): PaneLayout {
  if (layout.panes[paneId] === undefined) return layout
  const from = paneOf(layout, tab)
  let placed = from === null || from === paneId ? layout : removeTab(layout, tab, paneId)
  const pane = placed.panes[paneId]!
  const others = pane.tabs.filter((candidate) => candidate !== tab)
  const at = Math.max(0, Math.min(index ?? others.length, others.length))
  const tabs = [...others.slice(0, at), tab, ...others.slice(at)]
  const unchanged = tabs.length === pane.tabs.length && tabs.every((t, i) => t === pane.tabs[i])
  if (!unchanged || pane.active === null) {
    placed = {
      ...placed,
      panes: { ...placed.panes, [paneId]: { tabs, active: pane.active ?? tab } },
    }
  }
  return activate ? activateTab(placed, tab) : placed
}

/** Whether a tab is a new one, whose page offers what can open in its place. */
export function isNewTab(tab: PaneTab): boolean {
  return tabTarget(tab).kind === 'new-tab'
}

/**
 * Shows `tab` in pane `paneId`, which is focused, as what it stands for opens
 * there: in the place of the new tab the pane shows, which goes, or while it
 * shows none, last among its tabs. One the pane has already stays where it is
 * in it, and one of another pane leaves that. A new tab takes no other's
 * place.
 */
export function openTab(layout: PaneLayout, tab: PaneTab, paneId: string): PaneLayout {
  const pane = layout.panes[paneId]
  if (pane === undefined) return layout
  const { tabs, active } = pane
  const replaced = active !== null && isNewTab(active) && !isNewTab(tab) ? active : null
  const opened = tabs.includes(tab)
    ? activateTab(layout, tab)
    : placeTab(layout, tab, paneId, replaced === null ? undefined : tabs.indexOf(replaced))
  return replaced === null ? opened : removeTab(opened, replaced)
}

/** The node at `path`, or `null` when there is none. */
export function nodeAt(root: LayoutNode, path: NodePath): LayoutNode | null {
  let node: LayoutNode = root
  for (const index of path) {
    if (node.kind !== 'split') return null
    const child: LayoutNode | undefined = node.children[index]
    if (child === undefined) return null
    node = child
  }
  return node
}

/** The path to the pane `paneId`, or `null` when the layout has no such pane. */
export function pathOf(root: LayoutNode, paneId: string): number[] | null {
  if (root.kind === 'pane') return root.id === paneId ? [] : null
  for (const [index, child] of root.children.entries()) {
    const rest = pathOf(child, paneId)
    if (rest !== null) return [index, ...rest]
  }
  return null
}

/** `root` with the node at `path` replaced by what `change` makes of it. */
function replaceAt(
  root: LayoutNode,
  path: NodePath,
  change: (node: LayoutNode) => LayoutNode,
): LayoutNode {
  if (path.length === 0) return change(root)
  if (root.kind !== 'split') return root
  const [index, ...rest] = path
  return {
    ...root,
    children: root.children.map((child, at) =>
      at === index ? replaceAt(child, rest, change) : child,
    ),
  }
}

/**
 * A node as it is kept: a split of one child gives way to the child, a
 * split's child laid out the same way gives its children to it, sharing its
 * room as they shared the child's, and the sizes of a split add up to 1.
 */
function normalized(node: LayoutNode): LayoutNode {
  if (node.kind === 'pane') return node
  const children: LayoutNode[] = []
  const sizes: number[] = []
  for (const [index, child] of node.children.entries()) {
    const kept = normalized(child)
    const size = node.sizes[index] ?? 0
    if (kept.kind === 'split' && kept.axis === node.axis) {
      children.push(...kept.children)
      sizes.push(...kept.sizes.map((share) => share * size))
    } else {
      children.push(kept)
      sizes.push(size)
    }
  }
  if (children.length === 1) return children[0]!
  const total = sizes.reduce((sum, size) => sum + size, 0)
  return {
    kind: 'split',
    axis: node.axis,
    children,
    sizes: sizes.map((size) => (total > 0 ? size / total : 1 / sizes.length)),
  }
}

/**
 * Splits pane `paneId`: a new pane `newId`, without tabs, goes on `side` of
 * it, and the two share the room it had. The new pane is focused, and the
 * pane zoomed, if one was, no longer is.
 */
export function splitPane(
  layout: PaneLayout,
  paneId: string,
  side: Side,
  newId: string,
): PaneLayout {
  const path = pathOf(layout.root, paneId)
  if (path === null || layout.panes[newId] !== undefined) return layout
  const axis: SplitAxis = side === 'left' || side === 'right' ? 'row' : 'column'
  const before = side === 'left' || side === 'top'
  const added: PaneNode = { kind: 'pane', id: newId }
  const target: PaneNode = { kind: 'pane', id: paneId }
  const root = normalized(
    replaceAt(layout.root, path, () => ({
      kind: 'split',
      axis,
      children: before ? [added, target] : [target, added],
      sizes: [0.5, 0.5],
    })),
  )
  return {
    ...layout,
    root,
    panes: { ...layout.panes, [newId]: { tabs: [], active: null } },
    recent: [newId, ...layout.recent],
    zoomed: null,
  }
}

/**
 * Takes pane `paneId` out of the layout, with its tabs: the pane before it in
 * its split takes its room, or the one after it when it came first. The only
 * pane stays.
 */
export function removePane(layout: PaneLayout, paneId: string): PaneLayout {
  const path = pathOf(layout.root, paneId)
  if (path === null || path.length === 0) return layout
  const parentPath = path.slice(0, -1)
  const index = path.at(-1)!
  const root = normalized(
    replaceAt(layout.root, parentPath, (parent) => {
      if (parent.kind !== 'split') return parent
      const heir = index > 0 ? index - 1 : 1
      return {
        ...parent,
        children: parent.children.filter((_, at) => at !== index),
        sizes: parent.sizes
          .map((size, at) => (at === heir ? size + (parent.sizes[index] ?? 0) : size))
          .filter((_, at) => at !== index),
      }
    }),
  )
  const panes = { ...layout.panes }
  delete panes[paneId]
  return {
    ...layout,
    root,
    panes,
    recent: layout.recent.filter((id) => id !== paneId),
    zoomed: layout.zoomed === paneId ? null : layout.zoomed,
  }
}

/** The box of every node, splits included, by the path to it, in the room shown. */
function boxes(root: LayoutNode): Map<string, { node: LayoutNode; path: number[]; box: Box }> {
  const found = new Map<string, { node: LayoutNode; path: number[]; box: Box }>()
  const visit = (node: LayoutNode, path: number[], box: Box) => {
    found.set(path.join('/'), { node, path, box })
    if (node.kind === 'pane') return
    let offset = 0
    for (const [index, child] of node.children.entries()) {
      const size = node.sizes[index] ?? 0
      visit(
        child,
        [...path, index],
        node.axis === 'row'
          ? { x: box.x + offset * box.width, y: box.y, width: size * box.width, height: box.height }
          : {
              x: box.x,
              y: box.y + offset * box.height,
              width: box.width,
              height: size * box.height,
            },
      )
      offset += size
    }
  }
  visit(root, [], { x: 0, y: 0, width: 1, height: 1 })
  return found
}

/** The box of each pane shown: the zoomed pane alone takes the room. */
export function paneBoxes(layout: PaneLayout): Map<string, Box> {
  if (layout.zoomed !== null) return new Map([[layout.zoomed, { x: 0, y: 0, width: 1, height: 1 }]])
  const panes = new Map<string, Box>()
  for (const { node, box } of boxes(layout.root).values()) {
    if (node.kind === 'pane') panes.set(node.id, box)
  }
  return panes
}

/** A line between two neighbors in a split, which can be dragged to resize them. */
export interface Divider {
  /** The path to the split. */
  readonly path: NodePath
  /** It follows the split's child at this index. */
  readonly index: number
  readonly axis: SplitAxis
  /** Where it lies: across the split's box at `position`, a share of the room's width or height. */
  readonly position: number
  /** The split's box. */
  readonly box: Box
}

/** The dividers shown: none while a pane is zoomed. */
export function dividers(layout: PaneLayout): Divider[] {
  if (layout.zoomed !== null) return []
  const found: Divider[] = []
  for (const { node, path, box } of boxes(layout.root).values()) {
    if (node.kind !== 'split') continue
    let offset = 0
    for (const [index, size] of node.sizes.slice(0, -1).entries()) {
      offset += size
      found.push({
        path,
        index,
        axis: node.axis,
        position: node.axis === 'row' ? box.x + offset * box.width : box.y + offset * box.height,
        box,
      })
    }
  }
  return found
}

/**
 * How narrow (`row`) or short (`column`) a node can get, in CSS pixels, with
 * each of its panes at least `min`.
 */
function minLength(node: LayoutNode, axis: SplitAxis, min: Size): number {
  if (node.kind === 'pane') return axis === 'row' ? min.width : min.height
  const lengths = node.children.map((child) => minLength(child, axis, min))
  return node.axis === axis
    ? lengths.reduce((sum, length) => sum + length, 0)
    : Math.max(0, ...lengths)
}

/** How narrow the panes shown can get together, in CSS pixels, with each at least `min` wide. */
export function leastWidth(layout: PaneLayout, min: Size): number {
  return layout.zoomed === null ? minLength(layout.root, 'row', min) : min.width
}

/** How many of the panes shown lie side by side, where the most do. */
export function paneColumns(layout: PaneLayout): number {
  return leastWidth(layout, { width: 1, height: 1 })
}

/**
 * The sizes of the split at `path` once the divider after its child `index`
 * moved `delta` CSS pixels from where it was with `sizes`, in a room `room`
 * big: the two children beside it share their room anew, neither getting
 * smaller than the room its panes need at `min`, or than it was when it was
 * smaller than that already. `null` when there is no such split.
 */
export function movedDivider(
  layout: PaneLayout,
  path: NodePath,
  index: number,
  sizes: readonly number[],
  delta: number,
  room: Size,
  min: Size,
): number[] | null {
  const node = nodeAt(layout.root, path)
  const box = boxes(layout.root).get(path.join('/'))?.box
  if (node?.kind !== 'split' || box === undefined || index + 1 >= node.children.length) return null
  const length = node.axis === 'row' ? box.width * room.width : box.height * room.height
  if (length <= 0) return null
  const first = (sizes[index] ?? 0) * length
  const second = (sizes[index + 1] ?? 0) * length
  const lowest = Math.min(first, minLength(node.children[index]!, node.axis, min))
  const highest = Math.max(
    first,
    first + second - Math.min(second, minLength(node.children[index + 1]!, node.axis, min)),
  )
  const moved = Math.max(lowest, Math.min(first + delta, highest))
  return sizes.map((size, at) =>
    at === index ? moved / length : at === index + 1 ? (first + second - moved) / length : size,
  )
}

/** The layout with the split at `path` sharing its room by `sizes`. */
export function resizeSplit(
  layout: PaneLayout,
  path: NodePath,
  sizes: readonly number[],
): PaneLayout {
  const node = nodeAt(layout.root, path)
  if (node?.kind !== 'split' || node.sizes.length !== sizes.length) return layout
  if (node.sizes.every((size, index) => Math.abs(size - sizes[index]!) < 1e-9)) return layout
  return {
    ...layout,
    root: replaceAt(layout.root, path, (split) =>
      split.kind === 'split' ? { ...split, sizes } : split,
    ),
  }
}

/** A node sharing its room evenly among its children, and with `deep`, theirs too. */
function evened(node: LayoutNode, deep: boolean): LayoutNode {
  if (node.kind === 'pane') return node
  return {
    ...node,
    children: deep ? node.children.map((child) => evened(child, true)) : node.children,
    sizes: node.children.map(() => 1 / node.children.length),
  }
}

/** Every split sharing its room evenly among its children; with `path`, only the split there. */
export function equalize(layout: PaneLayout, path?: NodePath): PaneLayout {
  const root =
    path === undefined
      ? evened(layout.root, true)
      : replaceAt(layout.root, path, (node) => evened(node, false))
  const same = JSON.stringify(root) === JSON.stringify(layout.root)
  return same ? layout : { ...layout, root }
}

/** A way to go from a pane to a neighbor, or to move a divider. */
export type Direction = 'left' | 'right' | 'up' | 'down'

/**
 * The pane next to `paneId` toward `direction`: of the panes beside its edge
 * on that side, the one that shares most of that edge, or the one focused
 * last among those that share as much; `null` at the layout's edge.
 */
export function neighborPane(
  layout: PaneLayout,
  paneId: string,
  direction: Direction,
): string | null {
  const all = new Map<string, Box>()
  for (const { node, box } of boxes(layout.root).values()) {
    if (node.kind === 'pane') all.set(node.id, box)
  }
  const from = all.get(paneId)
  if (from === undefined) return null
  const near = 1e-6
  let best: { id: string; overlap: number; recency: number } | null = null
  for (const [id, box] of all) {
    if (id === paneId) continue
    const beside =
      direction === 'left'
        ? Math.abs(box.x + box.width - from.x) < near
        : direction === 'right'
          ? Math.abs(from.x + from.width - box.x) < near
          : direction === 'up'
            ? Math.abs(box.y + box.height - from.y) < near
            : Math.abs(from.y + from.height - box.y) < near
    if (!beside) continue
    const overlap =
      direction === 'left' || direction === 'right'
        ? Math.min(from.y + from.height, box.y + box.height) - Math.max(from.y, box.y)
        : Math.min(from.x + from.width, box.x + box.width) - Math.max(from.x, box.x)
    if (overlap <= near) continue
    const index = layout.recent.indexOf(id)
    const recency = index === -1 ? Number.MAX_SAFE_INTEGER : index
    if (
      best === null ||
      overlap > best.overlap + near ||
      (Math.abs(overlap - best.overlap) <= near && recency < best.recency)
    ) {
      best = { id, overlap, recency }
    }
  }
  return best?.id ?? null
}

/**
 * The divider that the key moving one toward `direction` moves for pane
 * `paneId`: in the nearest split around the pane that lays its children out
 * along that direction's axis, the divider after the child holding the pane,
 * or the one before it when it is the last child. `null` when no split lays
 * its children out that way.
 */
export function dividerToMove(
  layout: PaneLayout,
  paneId: string,
  direction: Direction,
): { path: number[]; index: number } | null {
  const axis: SplitAxis = direction === 'left' || direction === 'right' ? 'row' : 'column'
  const path = pathOf(layout.root, paneId)
  if (path === null) return null
  for (let depth = path.length - 1; depth >= 0; depth--) {
    const splitPath = path.slice(0, depth)
    const node = nodeAt(layout.root, splitPath)
    if (node?.kind !== 'split' || node.axis !== axis) continue
    const child = path[depth]!
    return { path: splitPath, index: child < node.children.length - 1 ? child : child - 1 }
  }
  return null
}

/**
 * Zooms the focused pane, or stops the zoom. The only pane can be zoomed too,
 * over what is beside the panes.
 */
export function toggleZoom(layout: PaneLayout): PaneLayout {
  return layout.zoomed === null ? { ...layout, zoomed: focusedPane(layout) } : stopZoom(layout)
}

/** The layout with no pane zoomed. */
export function stopZoom(layout: PaneLayout): PaneLayout {
  return layout.zoomed === null ? layout : { ...layout, zoomed: null }
}

/**
 * The root of the project that a tab names, which only those have that are
 * open in their row's layout alone, for as long as they have their tab: a
 * worktree's changes and a new tab. `null` for the others.
 */
export function tabProject(tab: PaneTab): string | null {
  const target = tabTarget(tab)
  return 'projectRoot' in target ? target.projectRoot : null
}

/**
 * The layout of a row holding just the tabs `open` holds, and those that are
 * open there alone (see `tabProject`): without the others, and with those it
 * lacks in its focused pane, after the tabs there, but for the sessions',
 * which have tabs only once they are shown; panes without tabs leave it.
 * `null` once it has no tab.
 */
export function withOpenTabs(layout: PaneLayout, open: readonly PaneTab[]): PaneLayout | null {
  const wanted = new Set(open)
  let kept = layout
  for (const tab of layoutTabs(layout)) {
    if (!wanted.has(tab) && tabProject(tab) === null) kept = removeTab(kept, tab)
  }
  for (const [id, pane] of Object.entries(kept.panes)) {
    if (pane.tabs.length === 0) kept = removePane(kept, id)
  }
  const have = new Set(layoutTabs(kept))
  for (const tab of open) {
    if (have.has(tab) || tabTarget(tab).kind === 'session') continue
    kept = placeTab(kept, tab, focusedPane(kept), undefined, false)
  }
  return layoutTabs(kept).length === 0 ? null : kept
}

/** The tab shown in the focused pane; `null` while that has none. */
export function shownTab(layout: PaneLayout): PaneTab | null {
  return layout.panes[focusedPane(layout)]?.active ?? null
}

/** Whether a tab is a file's. */
export function isFileTab(tab: PaneTab): boolean {
  return tabTarget(tab).kind === 'file'
}

/** Whether a pane shows a file. */
export function showsFile(pane: Pane | undefined): boolean {
  return pane?.active != null && isFileTab(pane.active)
}

/**
 * The panes that the file tree can be in, next to the file each of them shows:
 * first the one it was in last, then the others, the one focused last first.
 */
export function treePanes(layout: PaneLayout): string[] {
  const shown = paneBoxes(layout)
  const panes = layout.recent.filter((id) => shown.has(id) && showsFile(layout.panes[id]))
  return panes.includes(layout.tree ?? '') ? [...withFirst(panes, layout.tree!)] : panes
}

/**
 * The layout that keeps the pane the file tree is in, so that the tree stays
 * there as others show files too. While a pane is zoomed, it keeps the one the
 * tree goes back to.
 */
export function withTreePane(layout: PaneLayout): PaneLayout {
  const [tree] = layout.zoomed === null ? treePanes(layout) : []
  return tree === undefined || tree === layout.tree ? layout : { ...layout, tree }
}

/** Whether `layout` holds anything beyond a single new tab. */
export function hasOpenedTabs(layout: PaneLayout | null): boolean {
  if (layout === null) return false
  const tabs = layoutTabs(layout)
  return tabs.length > 1 || tabs.some((tab) => !isNewTab(tab))
}

/**
 * The tab to show once `tab`, shown before, has gone with the layout going
 * from `before` to `after`: the one its pane shows now, or, once its pane
 * has gone too, the one the focused pane shows. `null` without a tab.
 */
export function tabShownAfter(
  before: PaneLayout | undefined,
  after: PaneLayout | null | undefined,
  tab: PaneTab,
): PaneTab | null {
  if (after === null || after === undefined) return null
  const paneId = before === undefined ? null : paneOf(before, tab)
  const active = paneId === null ? null : (after.panes[paneId]?.active ?? null)
  return active ?? shownTab(after)
}

/**
 * The side of a pane `width` by `height` big that a tab dropped at (`x`, `y`)
 * on it splits a new pane off, as in Ghostty: the edge the point is nearest
 * to, the pane's size taken as a square, so that its diagonals part it into
 * four triangles, one for each side. A point as near to two edges goes to
 * the one first of left, right, top and bottom.
 */
export function dropSide(x: number, y: number, width: number, height: number): Side {
  const left = x / width
  const top = y / height
  const nearest = Math.min(left, 1 - left, top, 1 - top)
  if (nearest === left) return 'left'
  if (nearest === 1 - left) return 'right'
  return nearest === top ? 'top' : 'bottom'
}
