import {
  FileTree,
  type FileTreeBatchOperation,
  type FileTreeItemHandle,
  type FileTreeRenameEvent,
} from '@pierre/trees'
import {
  childPath,
  entryName,
  entryStem,
  folderAt,
  isFolderPath,
  isInEntry,
  movesInto,
  newFileName,
  parentPath,
  renamedPath,
  type EntryMove,
  type PanelFolder,
} from '../../shared/files'
import { api } from '../lib/api'
import scrollbarCss from '../scrollbars.css?inline'

/** The height of a row of the tree in CSS pixels. */
const ROW_HEIGHT = 28

/** How long a folder is dragged over before it opens, in milliseconds. */
const DRAG_OPEN_DELAY_MS = 500

/**
 * Inside a tree's shadow root: rows fade out at its edges, and under the
 * folders that stay at its top. There is no room for that at the tree's ends,
 * so a row with a background or a ring lies over the edges' fades, and the
 * folders have none while the keyboard goes through the rows.
 */
export const TREE_FADES_CSS = `
[data-file-tree-virtualized-sticky]::before,
[data-file-tree-virtualized-sticky]::after,
[data-file-tree-sticky-overlay-content]::after {
  content: '';
  position: sticky;
  z-index: 4;
  top: 0;
  flex-shrink: 0;
  height: 8px;
  margin-bottom: -8px;
  background: linear-gradient(var(--trees-bg), transparent);
  pointer-events: none;
}
[data-file-tree-virtualized-sticky]::after {
  top: auto;
  bottom: 0;
  margin: -8px 0 0;
  background: linear-gradient(transparent, var(--trees-bg));
}
[data-file-tree-sticky-overlay-content]::after {
  position: absolute;
  inset: 100% 0 auto;
}
[data-type="item"]:is(:hover, :focus-visible, [data-item-selected], [data-item-drag-target]) {
  z-index: 5;
}
[role="tree"]:has([data-type="item"]:focus-visible) [data-file-tree-sticky-overlay-content]::after {
  display: none;
}
`

/**
 * While entries are dragged, the rows show no hover: the browser takes the
 * pointer to be where the drag began, over whichever row gets there as a
 * folder opens. And the row with the keyboard focus has a ring only while the
 * keyboard is used, as elsewhere in Hoot, not once a click beside the rows
 * leaves it selected no more. The scrollbar is the window's.
 */
const TREE_CSS = `
${scrollbarCss}
${TREE_FADES_CSS}
[data-type="item"][data-item-focused]:not(:focus-visible)::before {
  outline: none;
}
[role="tree"]:has([data-item-dragging]) [data-type="item"]:hover:not([data-item-selected], [data-item-drag-target]) {
  background-color: var(--trees-bg);
  --truncate-marker-background-overlay-color: transparent;
}
`

/** What a name typed into the tree is for: a new file, a new folder, or an entry it renames. */
export type Naming = 'file' | 'folder' | 'rename'

export interface FolderTreeOptions {
  /** The folders shown expanded changed. */
  onExpandedChange(): void
  /**
   * Creates the entry named in the tree: an empty file, or an empty folder
   * for a folder path. Resolves with whether it did.
   */
  create(entry: string): Promise<boolean>
  /** Renames the entry `from` to `to`, as it was in the tree. Resolves with whether it did. */
  rename(from: string, to: string): Promise<boolean>
  /** Moves entries, as they were in the tree. Resolves with those of `moves` that moved. */
  move(moves: readonly EntryMove[]): Promise<readonly EntryMove[]>
  /** A name the tree did not take, and why: for a new entry, or for the entry `entry`. */
  refused(naming: Naming, entry: string, message: string): void
}

/** The entries dragged, or dragged last, and the tree they are dragged in: one drag goes on at a time. */
let dragged: { tree: FolderTree; entries: readonly string[] } | null = null

function isExpanded(item: FileTreeItemHandle | null): boolean {
  return item !== null && item.isDirectory() && 'isExpanded' in item && item.isExpanded()
}

/** A name without what file systems may write in another way: its case, and how its accents are made up. */
function folded(name: string): string {
  return name.normalize('NFC').toLowerCase()
}

/** Puts `text` in the field of a row in place of what it holds: the tree takes its text from its input events. */
function fill(field: HTMLInputElement, text: string): void {
  field.value = text
  field.dispatchEvent(new Event('input', { bubbles: true }))
}

/** A new entry whose row's field is open. */
interface NewEntry {
  kind: 'file' | 'folder'
  /** The path of its row until it has a name. */
  path: string
  /** What was selected before its row, which is selected itself. */
  selected: readonly string[]
}

/**
 * The tree of a file panel's folder: the folder's entries, read one folder
 * at a time as it is first expanded, then again whenever it is expanded
 * again, changes on disk or the window gets the focus. It outlives the panel
 * showing it, so the folders expanded and the file selected are as they were
 * left when the panel shows the folder again.
 *
 * Its rows also take names: a new file's or folder's, in a row of its own,
 * and an entry's new name, in the entry's row (F2, or Return on macOS). A new
 * file named without an extension becomes a Markdown file (see
 * `newFileName`). And they can be dragged, those selected together, into
 * another folder: onto its row, or that of a file in it, or for the folder
 * itself, onto a file at its top or below the rows. The tree shows either at
 * once, as the change on disk is made, and puts back what it showed before
 * when that fails.
 */
export class FolderTree {
  readonly model: FileTree
  /** The entries the tree holds of each folder listed, by the folder's path. */
  private listed = new Map<string, string[]>()
  /** The listings under way, by the folder's path. */
  private readonly listing = new Map<string, Promise<void>>()
  /** Folders to list again once their listing under way is done. */
  private readonly listAgain = new Set<string>()
  /** Folders to list once the changes to the entries under way are done. */
  private readonly afterChanges = new Set<string>()
  /** Every folder in the tree, listed or not. */
  private folders = new Set<string>()
  /** The folders shown expanded; the folder itself always is. */
  private expanded = new Set<string>([''])
  /** How many changes to the entries started, and how many of them are under way. */
  private changes = 0
  private changing = 0
  /** The new entry whose row's field takes its name, if one does. */
  private creating: NewEntry | null = null
  /** The entry whose row's field took a name last. */
  private naming: string | null = null
  /**
   * How many new entries, and how many files to show, were asked for: a
   * folder may be listed first, and only the last one asked for goes on then.
   */
  private creations = 0
  private reveals = 0
  /** Whether every folder is being collapsed (see `collapseAll`). */
  private isCollapsing = false
  private disposed = false

  constructor(
    private readonly folder: PanelFolder,
    private readonly options: FolderTreeOptions,
  ) {
    this.model = new FileTree({
      paths: [],
      itemHeight: ROW_HEIGHT,
      stickyFolders: true,
      search: false,
      unsafeCSS: TREE_CSS,
      renaming: {
        canRename: (item) => {
          this.naming = item.isFolder ? `${item.path}/` : item.path
          return true
        },
        onRename: (event) => this.named(event),
        onError: (message) => this.refused(message),
      },
      dragAndDrop: {
        canDrag: (entries) => {
          dragged = { tree: this, entries }
          return true
        },
        canDrop: ({ target }) => this.canDropInto(target.directoryPath ?? ''),
        openOnDropDelay: DRAG_OPEN_DELAY_MS,
        onDropComplete: ({ target }) => void this.dropInto(target.directoryPath ?? ''),
        // Another entry has the name of one of them there: the others move.
        onDropError: (_message, { target }) => void this.dropInto(target.directoryPath ?? ''),
      },
    })
    this.model.subscribe(() => {
      this.followNewEntry()
      if (!this.isCollapsing) this.followExpansion()
    })
    void this.list('')
  }

  /** The folders shown expanded, by their paths: `''` for the folder itself, and every expanded folder in it. */
  expandedFolders(): string[] {
    return [...this.expanded]
  }

  /** Whether a row's field takes the name of a new entry. */
  get isNamingNewEntry(): boolean {
    return this.creating !== null
  }

  /** Lists a folder again if the tree holds its entries, as when it changed on disk. */
  refresh(directory: string): void {
    if (this.listed.has(directory)) void this.list(directory)
  }

  /** Lists every folder shown expanded again, as when the window gets the focus. */
  refreshExpanded(): void {
    for (const directory of this.expanded) void this.list(directory)
  }

  /** Collapses every folder, also those in a folder that is collapsed. */
  collapseAll(): void {
    this.leaveField()
    // What follows from it is done once, not for each of them.
    this.isCollapsing = true
    for (const folder of this.expandedFolders()) {
      const item = this.model.getItem(folder)
      if (item !== null && 'collapse' in item) item.collapse()
    }
    this.isCollapsing = false
    this.followExpansion()
  }

  /**
   * Shows the file `path`: the folders it is in expand, and its row is
   * selected and, unless it is in sight, scrolled to the middle. Those that do
   * not hold it as far as the tree knows are listed first: they were not yet,
   * or changed while they were collapsed. Nothing changes when the file is not
   * there, as one that was deleted.
   */
  async reveal(path: string): Promise<void> {
    this.leaveField()
    const reveal = ++this.reveals
    const folders: string[] = []
    let row = ''
    for (const name of path.split('/')) {
      let found = this.entryIn(row, name)
      if (found === undefined) {
        await this.list(row).catch(() => {})
        if (this.disposed || reveal !== this.reveals) return
        found = this.entryIn(row, name)
      }
      if (found === undefined) return
      row = found
      if (isFolderPath(row)) folders.push(row)
    }
    if (isFolderPath(row)) return
    for (const folder of folders) {
      const item = this.model.getItem(folder)
      if (item !== null && 'expand' in item) item.expand()
    }
    this.select(row)
    this.model.scrollToPath(row, { offset: this.isInSight(row) ? 'nearest' : 'center' })
  }

  /** Makes `path` the only entry selected; nothing is for `null`, or for a path the tree does not hold. */
  select(path: string | null): void {
    for (const selected of this.model.getSelectedPaths()) {
      if (selected !== path) this.model.getItem(selected)?.deselect()
    }
    if (path !== null && !this.model.getSelectedPaths().includes(path)) {
      this.model.getItem(path)?.select()
    }
  }

  /**
   * Opens a row for a new file, or folder, in the folder `into` (`''` for the
   * folder itself), which expands, with a field for its name: Enter creates
   * it, and Escape or an empty name takes the row away, after which what was
   * selected is again. Without `into`, it goes in the folder selected, or
   * beside the file selected. A folder not listed yet is listed first, as the
   * rows of its entries would otherwise come in while the field is open and
   * could take the field's keyboard focus away: a folder holding only the new
   * one shows as one row with it until they do.
   */
  async startCreating(kind: 'file' | 'folder', into?: string): Promise<void> {
    this.leaveField()
    const creation = ++this.creations
    const parent = into ?? this.selectedFolder()
    if (!this.listed.has(parent)) await this.list(parent).catch(() => {})
    if (this.disposed || creation !== this.creations) return
    if (parent !== '' && !this.folders.has(parent)) return
    // The row's own name, which no entry has, is blank, so that the row
    // goes when no name is typed: the tree takes a blank name for none. It is
    // not that of a field closed just now, or the tree, which shows both
    // changes at once, takes the new field for that one and gives it no focus.
    const isTaken = (path: string) => this.has(path) || this.naming === path
    let name = ' '
    while (isTaken(`${parent}${name}`) || isTaken(`${parent}${name}/`)) name += ' '
    const path = `${parent}${name}${kind === 'folder' ? '/' : ''}`
    const selected = this.model.getSelectedPaths()
    // The page would not hear of the field taking the keyboard focus from a
    // row of the tree (see `readyNameField`).
    this.focused()?.blur()
    this.model.add(path)
    this.creating = { kind, path, selected }
    // The row goes when it takes no name (see `followNewEntry`).
    if (!this.model.startRenaming(path, { removeIfCanceled: true })) this.drop(path)
  }

  /** Opens the field of an entry's row for its new name: Enter renames it, Escape leaves it as it was. */
  startRenaming(entry: string): void {
    this.model.startRenaming(entry)
  }

  /**
   * Readies the field of a row as it takes the keyboard focus, which the tree
   * gives it with all of its text selected. A new entry's is emptied: the
   * row's blank name would show as a selected blank rather than a caret. A
   * new file's gets its extension once it is typed (see `completeName`). Of
   * a file's name, only what comes before its extension is selected, so that
   * what is typed keeps the extension.
   */
  readyNameField(field: HTMLInputElement): void {
    const name = field.value
    if (name.trim() === '') {
      if (this.creating === null || name === '') return
      fill(field, '')
      if (this.creating.kind === 'file') this.completeName(field)
      return
    }
    // Not once something was typed, nor for a folder, whose name has no extension.
    if (this.naming === null || isFolderPath(this.naming) || name !== entryName(this.naming)) return
    // The tree selects the text right after it gives the field the focus.
    queueMicrotask(() => field.setSelectionRange(0, entryStem(name).length))
  }

  /** Moves the row of an entry renamed elsewhere, as on its tab, from `from` to `to`. */
  follow(from: string, to: string): Promise<void> {
    return this.change([parentPath(to)], async () => {
      this.moveRows([{ from, to }])
    })
  }

  /**
   * Whether what is dragged can be dropped in the folder `into`: some of it
   * is elsewhere, and none of it is that folder, or holds it.
   */
  canDropInto(into: string): boolean {
    const entries = dragged?.tree === this ? dragged.entries : []
    return movesInto(entries, into).length > 0 && !entries.some((entry) => isInEntry(into, entry))
  }

  /**
   * Moves what was dragged into the folder `into`, where the tree may show it
   * already. A folder not listed yet is listed first: with only the folder
   * dropped in it, it would show as one row with that one. It is not while
   * something is dragged over it, as its row would become that of the only
   * folder in it, and what is dropped would go in there.
   */
  async dropInto(into: string): Promise<void> {
    if (dragged?.tree !== this) return
    const moves = movesInto(dragged.entries, into)
    dragged = null
    if (moves.length === 0) return
    if (!this.listed.has(into)) await this.list(into).catch(() => {})
    await this.moveEntries(moves, (entries) => this.options.move(entries))
  }

  /**
   * Moves the rows of entries as `moves` say, unless they are there already,
   * and the entries on disk with `work`, which resolves with the moves it
   * made: the other rows go back.
   */
  moveEntries(
    moves: readonly EntryMove[],
    work: (moves: readonly EntryMove[]) => Promise<readonly EntryMove[]>,
  ): Promise<void> {
    const folders = moves.flatMap(({ from, to }) => [parentPath(from), parentPath(to)])
    return this.change(folders, async () => {
      const shown = this.moveRows(moves)
      const moved = new Set(await work(moves).catch(() => []))
      const stayed = shown.filter((move) => !moved.has(move))
      this.moveRows(stayed.map(({ from, to }) => ({ from: to, to: from })))
    })
  }

  dispose(): void {
    this.disposed = true
    this.model.cleanUp()
  }

  /** Whether the tree holds the entry `path`: a folder's ends with `/`, a file's does not. */
  private has(path: string): boolean {
    return this.model.getItem(path)?.getPath() === path
  }

  /** The entry named `name` that the tree holds in the folder `directory`, however the disk writes the name. */
  private entryIn(directory: string, name: string): string | undefined {
    const entries = this.listed.get(directory) ?? []
    return (
      entries.find((entry) => entryName(entry) === name) ??
      entries.find((entry) => folded(entryName(entry)) === folded(name))
    )
  }

  /** Whether the row of the entry `path` is in sight, at least in part, as far as the tree is scrolled now. */
  private isInSight(path: string): boolean {
    const root = this.model.getFileTreeContainer()?.shadowRoot
    const scroller = root?.querySelector('[data-file-tree-virtualized-scroll]')
    if (scroller == null) return false
    const rows = this.model.getVisibleRows(0, this.model.getVisibleCount() - 1)
    const top = rows.findIndex((row) => row.path === path) * ROW_HEIGHT - scroller.scrollTop
    return top > -ROW_HEIGHT && top < scroller.clientHeight
  }

  /** The row of the tree with the keyboard focus, or the field in it. */
  private focused(): HTMLElement | null {
    const element = this.model.getFileTreeContainer()?.shadowRoot?.activeElement
    return (element as HTMLElement | null | undefined) ?? null
  }

  /**
   * Completes the name typed for a new file (see `newFileName`) as Enter is
   * pressed in its field, or the field loses the keyboard focus: before the
   * tree takes it, which refuses a name that another entry has.
   */
  private completeName(field: HTMLInputElement): void {
    const complete = () => {
      const name = field.value.trim()
      // The tree may have the field take another name since, such as a folder's.
      if (name !== '' && this.creating?.kind === 'file') fill(field, newFileName(name))
    }
    field.addEventListener('blur', complete, true)
    field.addEventListener(
      'keydown',
      (event) => {
        // Enter also takes what an input method offers.
        if (event.key === 'Enter' && !event.isComposing) complete()
      },
      true,
    )
  }

  /** Closes the field that is open, if one is, keeping the name typed, as a click elsewhere does. */
  private leaveField(): void {
    const focused = this.focused()
    if (focused?.dataset.itemRenameInput !== undefined) focused.blur()
  }

  /** The folder selected, or that of the file selected; the folder itself when none is. */
  private selectedFolder(): string {
    const selected = this.model.getSelectedPaths()
    const focused = this.model.getFocusedPath()
    return folderAt(selected.find((path) => path === focused) ?? selected[0] ?? '')
  }

  /** Leaves what no row shows selected no more: nothing is done to an entry that is out of sight. */
  private deselectHidden(): void {
    const rows = this.model.getVisibleRows(0, this.model.getVisibleCount() - 1)
    const shown = new Set(rows.map(({ path }) => path))
    for (const path of this.model.getSelectedPaths()) {
      if (!shown.has(path)) this.model.getItem(path)?.deselect()
    }
  }

  /** Selects the entries `paths` again, unless others were meanwhile. */
  private reselect(paths: readonly string[]): void {
    if (this.model.getSelectedPaths().length > 0) return
    for (const path of paths) this.model.getItem(path)?.select()
  }

  /** Notes that a new entry's row went without an entry, as when Escape closed its field. */
  private followNewEntry(): void {
    const { creating } = this
    if (creating === null || this.has(creating.path)) return
    this.creating = null
    this.reselect(creating.selected)
  }

  /**
   * Takes a name typed into a row: a new entry's, which is created, or an
   * entry's new name, which it is renamed to. The tree has the row at the
   * new path already once this returns; when the change on disk fails, the
   * row goes back to where it was, and a new entry's row goes.
   */
  private named({ sourcePath, destinationPath, isFolder }: FileTreeRenameEvent): void {
    const from = isFolder ? `${sourcePath}/` : sourcePath
    const to = isFolder ? `${destinationPath}/` : destinationPath
    const creating = this.creating
    if (creating !== null && creating.path === from) {
      this.creating = null
      this.noteAdded(to)
      void this.change([parentPath(to)], async () => {
        if (await this.options.create(to).catch(() => false)) return
        this.drop(to)
        this.reselect(creating.selected)
      })
      return
    }
    this.noteMoved(from, to)
    void this.change([parentPath(to)], async () => {
      const renamed = await this.options.rename(from, to).catch(() => false)
      // Back to where it was.
      if (!renamed) this.moveRows([{ from: to, to: from }])
    })
  }

  /** A name the tree did not take, as one that is empty or that another entry has. */
  private refused(message: string): void {
    const creating = this.creating
    if (creating !== null && creating.path === this.naming) {
      // Nothing was created, so its row goes (see `followNewEntry`).
      this.drop(creating.path)
      this.options.refused(creating.kind, '', message)
      return
    }
    this.options.refused('rename', this.naming ?? '', message)
  }

  /**
   * Runs a change to the entries of the folders `directories`, which the tree
   * shows already: listings it overlaps, which may miss what it did, are
   * done again once the changes under way are over, and the folders are listed
   * then, as they are on disk.
   */
  private async change(directories: readonly string[], work: () => Promise<void>): Promise<void> {
    this.changes++
    this.changing++
    try {
      await work()
    } finally {
      this.changing--
      if (!this.disposed) {
        for (const directory of new Set(directories)) this.refresh(directory)
        if (this.changing === 0) {
          for (const again of this.afterChanges) void this.list(again)
          this.afterChanges.clear()
        }
      }
    }
  }

  /** Takes a row that is not on disk out of the tree, as a new entry's that could not be created. */
  private drop(path: string): void {
    if (this.has(path)) this.model.remove(path, { recursive: isFolderPath(path) })
    this.noteRemoved(path)
  }

  /**
   * Moves rows as `moves` say, and notes those that the tree moved itself.
   * One stays that has no row to move, or no folder to go in, and one whose
   * name another entry has there: listing the folders again shows what is in
   * them. Returns the moves that were made.
   */
  private moveRows(moves: readonly EntryMove[]): EntryMove[] {
    const made = moves.filter(({ from, to }) => !this.has(from) && this.has(to))
    const toMake = new Map<string, EntryMove>()
    for (const move of moves) {
      const { from, to } = move
      const folder = parentPath(to)
      if (!this.has(from) || this.has(to) || (folder !== '' && !this.has(folder))) continue
      if (!toMake.has(to)) toMake.set(to, move)
    }
    made.push(...toMake.values())
    for (const { from, to } of made) this.noteMoved(from, to)
    if (toMake.size > 0) {
      this.model.batch([...toMake.values()].map(({ from, to }) => ({ type: 'move', from, to })))
    }
    // A folder that the tree moved itself is at a path that was not expanded.
    this.followExpansion()
    // What went in a folder that is collapsed has no row.
    this.deselectHidden()
    return made
  }

  /** Notes an entry added to the tree among its folder's entries. */
  private noteAdded(path: string): void {
    const parent = parentPath(path)
    const entries = this.listed.get(parent)
    if (entries !== undefined && !entries.includes(path))
      this.listed.set(parent, [...entries, path])
    if (isFolderPath(path)) this.folders.add(path)
  }

  /** Notes an entry taken out of the tree, with every entry in it. */
  private noteRemoved(path: string): void {
    const parent = parentPath(path)
    const entries = this.listed.get(parent)
    if (entries !== undefined)
      this.listed.set(
        parent,
        entries.filter((entry) => entry !== path),
      )
    this.forget(path)
  }

  /** Notes that the entry `from`, and for a folder every entry in it, is at `to` now. */
  private noteMoved(from: string, to: string): void {
    const moved = (path: string) => renamedPath(path, from, to) ?? path
    this.listed = new Map(
      [...this.listed].map(([directory, entries]) => [moved(directory), entries.map(moved)]),
    )
    const [left, entered] = [parentPath(from), parentPath(to)]
    if (left !== entered) {
      const others = this.listed.get(left)?.filter((entry) => entry !== to)
      if (others !== undefined) this.listed.set(left, others)
      this.noteAdded(to)
    }
    this.folders = new Set([...this.folders].map(moved))
    if (this.creating !== null) {
      this.creating = { ...this.creating, selected: this.creating.selected.map(moved) }
    }
    const expanded = new Set([...this.expanded].map(moved))
    const followed = [...expanded].some((directory) => !this.expanded.has(directory))
    this.expanded = expanded
    if (followed) this.options.onExpandedChange()
  }

  /**
   * Notes which folders are expanded: one expanded for the first time is
   * listed, and one expanded again is listed again, as it may have changed
   * while collapsed, when it was not followed. What is in one that collapsed
   * is selected no more.
   */
  private followExpansion(): void {
    const expanded = new Set<string>([''])
    for (const folder of this.folders) {
      if (isExpanded(this.model.getItem(folder))) expanded.add(folder)
    }
    let changed = expanded.size !== this.expanded.size
    for (const folder of expanded) {
      if (this.expanded.has(folder)) continue
      changed = true
      void this.list(folder)
    }
    const collapsed = [...this.expanded].some((folder) => !expanded.has(folder))
    this.expanded = expanded
    if (collapsed) this.deselectHidden()
    if (changed) this.options.onExpandedChange()
  }

  /**
   * Reads a folder's entries and puts them in the tree in place of those it
   * held. While they are being read already, that is what it waits for, and
   * they are read once more after it.
   */
  private list(directory: string): Promise<void> {
    const underWay = this.listing.get(directory)
    if (underWay !== undefined) {
      this.listAgain.add(directory)
      return underWay
    }
    const listing = this.read(directory).finally(() => {
      this.listing.delete(directory)
      if (this.listAgain.delete(directory) && !this.disposed) void this.list(directory)
    })
    this.listing.set(directory, listing)
    return listing
  }

  private async read(directory: string): Promise<void> {
    const changes = this.changes
    const result = await api.listFolder(this.folder, directory)
    if (this.disposed) return
    // A folder that left the tree meanwhile, as one renamed, is listed no more.
    if (directory !== '' && !this.folders.has(directory)) return
    if (this.changing > 0) {
      this.afterChanges.add(directory)
      return
    }
    if (this.changes !== changes) {
      this.listAgain.add(directory)
      return
    }
    if (result.kind === 'listed') {
      this.replaceEntries(
        directory,
        result.entries.map((entry) => childPath(directory, entry)),
      )
    } else if (result.kind === 'missing') {
      this.replaceEntries(directory, [])
    }
  }

  /**
   * Puts a folder's entries in the tree in place of those it held. Only what
   * the tree has, or lacks, changes: a new entry's row, which no listing
   * holds, stays.
   */
  private replaceEntries(directory: string, paths: string[]): void {
    const before = this.listed.get(directory) ?? []
    const now = new Set(paths)
    const had = new Set(before)
    const operations: FileTreeBatchOperation[] = []
    for (const path of before) {
      if (now.has(path)) continue
      if (this.has(path)) operations.push({ type: 'remove', path, recursive: true })
      this.forget(path)
    }
    for (const path of paths) {
      if (had.has(path)) continue
      if (!this.has(path)) operations.push({ type: 'add', path })
      if (isFolderPath(path)) this.folders.add(path)
    }
    this.listed.set(directory, paths)
    if (operations.length > 0) this.model.batch(operations)
  }

  /** Forgets a folder that left the tree, and every folder in it. */
  private forget(path: string): void {
    if (!isFolderPath(path)) return
    // Deleting from a set or a map while going through it leaves out only what was deleted.
    for (const folder of this.folders) if (folder.startsWith(path)) this.folders.delete(folder)
    for (const listed of this.listed.keys()) {
      if (listed.startsWith(path)) this.listed.delete(listed)
    }
  }
}
