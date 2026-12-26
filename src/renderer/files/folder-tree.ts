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
  isFolderPath,
  parentPath,
  renamedPath,
  type PanelFolder,
} from '../../shared/files'
import { api } from '../lib/api'

/** The height of a row of the tree in CSS pixels. */
const ROW_HEIGHT = 28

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
  /** A name the tree did not take, and why: for a new entry, or for the entry `entry`. */
  refused(naming: Naming, entry: string, message: string): void
}

function isExpanded(item: FileTreeItemHandle | null): boolean {
  return item !== null && item.isDirectory() && 'isExpanded' in item && item.isExpanded()
}

/**
 * The tree of a file panel's folder: the folder's entries, read one folder
 * at a time as it is first expanded, then again whenever it is expanded
 * again, changes on disk or the window gets the focus. It outlives the panel
 * showing it, so the folders expanded and the file selected are as they were
 * left when the panel shows the folder again.
 *
 * Its rows also take names: a new file's or folder's, in a row of its own,
 * and an entry's new name, in the entry's row (F2, or Return on macOS). The
 * tree shows the name at once, as the change on disk is made, and puts back
 * what it showed before when that fails.
 */
export class FolderTree {
  readonly model: FileTree
  /** The entries the tree holds of each folder listed, by the folder's path. */
  private listed = new Map<string, string[]>()
  private readonly listing = new Set<string>()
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
  /** The row of a new entry, whose field takes its name. */
  private creating: { path: string; kind: 'file' | 'folder' } | null = null
  /** The entry whose row's field took a name last. */
  private naming: string | null = null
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
      renaming: {
        canRename: (item) => {
          this.naming = item.isFolder ? `${item.path}/` : item.path
          return true
        },
        onRename: (event) => this.named(event),
        onError: (message) => this.refused(message),
      },
    })
    this.model.subscribe(() => this.followExpansion())
    void this.list('')
  }

  /** The folders shown expanded, by their paths: `''` for the folder itself, and every expanded folder in it. */
  expandedFolders(): string[] {
    return [...this.expanded]
  }

  /** Lists a folder again if the tree holds its entries, as when it changed on disk. */
  refresh(directory: string): void {
    if (this.listed.has(directory)) void this.list(directory)
  }

  /** Lists every folder shown expanded again, as when the window gets the focus. */
  refreshExpanded(): void {
    for (const directory of this.expanded) void this.list(directory)
  }

  /**
   * Makes `path` the selected entry, as when its file's tab is selected;
   * nothing is selected for `null`, or for a path the tree does not hold.
   */
  select(path: string | null): void {
    for (const selected of this.model.getSelectedPaths()) {
      if (selected !== path) this.model.getItem(selected)?.deselect()
    }
    if (path !== null && !this.model.getSelectedPaths().includes(path)) {
      this.model.getItem(path)?.select()
    }
  }

  /**
   * Opens a row for a new file, or folder, in the folder `parent` (`''` for
   * the folder itself), which expands, with a field for its name: Enter
   * creates it, and Escape or an empty name takes the row away. A folder not
   * listed yet is listed first, as the rows of its entries would otherwise
   * come in while the field is open and could take the field's keyboard
   * focus away: a folder holding only the new one shows as one row with it
   * until they do.
   */
  async startCreating(parent: string, kind: 'file' | 'folder'): Promise<void> {
    if (parent !== '' && !this.listed.has(parent)) await this.list(parent)
    if (this.disposed || (parent !== '' && !this.folders.has(parent))) return
    // The row's own name, which no entry has, is blank, so that the row
    // goes when no name is typed: the tree takes a blank name for none.
    let name = ' '
    while (this.has(`${parent}${name}`) || this.has(`${parent}${name}/`)) name += ' '
    const path = `${parent}${name}${kind === 'folder' ? '/' : ''}`
    this.model.add(path)
    this.creating = { path, kind }
    if (!this.model.startRenaming(path, { removeIfCanceled: true })) {
      this.creating = null
      this.drop(path)
    }
  }

  /** Opens the field of an entry's row for its new name: Enter renames it, Escape leaves it as it was. */
  startRenaming(entry: string): void {
    this.model.startRenaming(entry)
  }

  /**
   * Readies the field of a row as it takes the keyboard focus, which the tree
   * gives it with all of its text selected. A new entry's is emptied: the
   * row's blank name would show as a selected blank rather than a caret. Of a
   * file's name, only what comes before its extension is selected, so that
   * what is typed keeps the extension.
   */
  readyNameField(field: HTMLInputElement): void {
    const name = field.value
    if (name.trim() === '') {
      if (this.creating === null || name === '') return
      field.value = ''
      // The tree takes the field's text from its input events.
      field.dispatchEvent(new Event('input', { bubbles: true }))
      return
    }
    // Not once something was typed, nor for a folder, whose name has no extension.
    if (this.naming === null || isFolderPath(this.naming) || name !== entryName(this.naming)) return
    // The tree selects the text right after it gives the field the focus.
    queueMicrotask(() => field.setSelectionRange(0, entryStem(name).length))
  }

  /** Moves the row of an entry renamed elsewhere, as on its tab, from `from` to `to`. */
  follow(from: string, to: string): Promise<void> {
    return this.change(parentPath(to), async () => this.move(from, to))
  }

  dispose(): void {
    this.disposed = true
    this.model.cleanUp()
  }

  /** Whether the tree holds the entry `path`: a folder's ends with `/`, a file's does not. */
  private has(path: string): boolean {
    return this.model.getItem(path)?.getPath() === path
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
      void this.change(parentPath(to), async () => {
        const created = await this.options.create(to).catch(() => false)
        if (!created) this.drop(to)
      })
      return
    }
    this.noteMoved(from, to)
    void this.change(parentPath(to), async () => {
      const renamed = await this.options.rename(from, to).catch(() => false)
      // Back to where it was.
      if (!renamed) this.move(to, from)
    })
  }

  /** A name the tree did not take, as one that is empty or that another entry has. */
  private refused(message: string): void {
    const creating = this.creating
    if (creating !== null && creating.path === this.naming) {
      // Nothing was created, so its row goes.
      this.creating = null
      this.drop(creating.path)
      this.options.refused(creating.kind, '', message)
      return
    }
    this.options.refused('rename', this.naming ?? '', message)
  }

  /**
   * Runs a change to the entries of the folder `directory`, which the tree
   * shows already: listings it overlaps, which may miss what it did, are
   * done again once the changes under way are over, and the folder is listed
   * then, as it is on disk.
   */
  private async change(directory: string, work: () => Promise<void>): Promise<void> {
    this.changes++
    this.changing++
    try {
      await work()
    } finally {
      this.changing--
      if (!this.disposed) {
        this.refresh(directory)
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

  /** Moves the row at `from` to `to`, where its entry is, unless it is there already. */
  private move(from: string, to: string): void {
    const moves = this.has(from) && !this.has(to)
    this.noteMoved(from, to)
    if (moves) this.model.move(from, to)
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
    this.folders = new Set([...this.folders].map(moved))
    const expanded = new Set([...this.expanded].map(moved))
    const followed = [...expanded].some((directory) => !this.expanded.has(directory))
    this.expanded = expanded
    if (followed) this.options.onExpandedChange()
  }

  /**
   * Notes which folders are expanded: one expanded for the first time is
   * listed, and one expanded again is listed again, as it may have changed
   * while collapsed, when it was not followed.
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
    this.expanded = expanded
    if (changed) this.options.onExpandedChange()
  }

  /** Reads a folder's entries and puts them in the tree in place of those it held. */
  private async list(directory: string): Promise<void> {
    if (this.listing.has(directory)) {
      this.listAgain.add(directory)
      return
    }
    this.listing.add(directory)
    const changes = this.changes
    try {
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
    } finally {
      this.listing.delete(directory)
      if (this.listAgain.delete(directory) && !this.disposed) void this.list(directory)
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
