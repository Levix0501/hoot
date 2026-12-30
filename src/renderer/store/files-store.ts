import { FolderInputIcon } from '@hugeicons/core-free-icons'
import { getFiletypeFromFileName } from '@pierre/diffs'
import { EditStateManager } from '@pierre/diffs/edit'
import { createElement } from 'react'
import { create } from 'zustand'
import { trashName } from '../../shared/file-manager'
import { FILE_TREE_WIDTH, fileTreeWidthWithin, type FilePanelLayout } from '../../shared/file-panel'
import {
  entryExtension,
  entryName,
  fileNames,
  folderKey,
  isFolderPath,
  isInEntry,
  isMarkdownPath,
  isOutsidePath,
  outermostEntries,
  parentPath,
  renamedFile,
  renamedPath,
  shownPath,
  type AddressChanges,
  type EntryMove,
  type FileVersion,
  type PanelFolder,
  type ReadFileResult,
} from '../../shared/files'
import { messages } from '../../shared/i18n/messages'
import { parseRemotePath } from '../../shared/remote'
import { Icon } from '../components/icon'
import { FolderTree, type Naming } from '../files/folder-tree'
import { api } from '../lib/api'
import { diskChange } from '../lib/file-sync'
import { toast } from '../lib/toast'
import { useRemoteStore } from './remote-store'
import { CHAT_TABS } from './session-order'

/** How long a file waits after its last edit before it is saved, in milliseconds. */
export const AUTOSAVE_DELAY_MS = 3_000

/**
 * Markdown files longer than this many characters show only their text:
 * formatting one takes more than a second for each million characters,
 * during which nothing else happens in the window.
 */
export const MARKDOWN_PREVIEW_MAX_LENGTH = 500_000

/**
 * How long after the last edit a change on disk that conflicts with the
 * edits waits before the editor gives way to the difference, in
 * milliseconds: not while the user is typing.
 */
const CONFLICT_TYPING_DELAY_MS = 550

/** How many of the files whose links could not be updated a toast names. */
const FILES_NAMED = 5

/** An open text file: what the file held, what the editor holds, and how saving goes. */
export interface OpenText {
  /** What the file held when it was last read or saved. */
  base: string
  /** What the editor holds; edits are unsaved while it differs from `base`. */
  local: string
  /** The file's version when it was last read or saved, which saving checks first. */
  version: FileVersion
  /** Whether the file starts with a byte order mark, which saving keeps. */
  bom: boolean
  /** The folder a file outside the folder refers to others from (see `ReadFileResult`). */
  top?: string
  /**
   * How many times the editor started over with `local`, as when it takes
   * text it could not take as an edit: it is part of the editor's key.
   */
  generation: number
  saving: boolean
  /** Why the last save failed, until the next one succeeds. */
  saveError: string | null
  /** What the file holds now, when it changed on disk while edits were unsaved. */
  conflict: { disk: string; version: FileVersion } | null
  /** Whether the file is no longer on disk. */
  deleted: boolean
}

export type TabContent =
  | { kind: 'loading' }
  | { kind: 'text'; text: OpenText }
  /** A picture: an object URL of its bytes, and its file's version when it was read. */
  | { kind: 'image'; url: string; version: FileVersion }
  | { kind: 'not-text' }
  | { kind: 'too-large'; size: number }
  | { kind: 'missing' }
  | { kind: 'error'; message: string }

export interface FileTab {
  /** Tells a tab from one opened again later for the same file. */
  id: number
  /** The file's path from the folder (see `src/shared/files.ts`). */
  path: string
  /**
   * What the tab of an SVG or Markdown file shows: its image or its preview,
   * as it does at first, or its text, which the user switches between; `null`
   * for any other file, and for a Markdown file too long to preview.
   */
  view: FileView | null
  content: TabContent
}

/**
 * What the tab of an SVG or Markdown file shows: the image an SVG file's
 * text draws, a Markdown file's text formatted (`preview`, which edits the
 * text as it shows), or the text itself.
 */
export type FileView = 'image' | 'preview' | 'text'

/** What a file's tab shows at first, in place of its text: `null` for a file that shows only its text. */
export function formattedView(path: string): FileView | null {
  if (entryExtension(path) === 'svg') return 'image'
  return isMarkdownPath(path) ? 'preview' : null
}

/**
 * The files open in a folder, in the order they were opened; where their
 * tabs are, and which of them shows, the panes of the folder's row of tabs
 * say (see `pane-layout.ts`).
 */
export interface FolderFiles {
  folder: PanelFolder
  tabs: FileTab[]
}

/**
 * Where the entries of a folder go when they are deleted, by the name
 * buttons give it: as on the computer the folder is on.
 */
export function trashNameOf(folder: PanelFolder): string {
  const remote = parseRemotePath(folder.projectRoot)
  if (remote === null) return trashName(api.platform)
  const computer = useRemoteStore
    .getState()
    .remote?.computers.find((candidate) => candidate.id === remote.computerId)
  return trashName(computer?.platform ?? '')
}

/** Entries of a folder the user asked to move to the Trash, until they say whether to. */
export interface Deletion {
  key: string
  folder: PanelFolder
  /** The entries, none of them in another (see `outermostEntries`). */
  entries: string[]
}

export interface FilesState {
  /** Whether the panel of the folder's tree is shown, and how wide it is. */
  layout: FilePanelLayout
  /** The key of the folder whose panel is on screen; `null` while none is. */
  shown: string | null
  /** What each folder's panel has open, by folder key (see `folderKey`). */
  folders: Record<string, FolderFiles>
  /** A tab with edits that could not be saved, which closing loses once the user confirms. */
  discarding: { key: string; path: string } | null
  /** Entries that go to the Trash once the user confirms it. */
  deleting: Deletion | null
  /** A file whose name the user edits, until it has its new one or they keep the one it has. */
  renaming: { folder: PanelFolder; path: string } | null
  setLayout(layout: FilePanelLayout): void
  setPanelOpen(open: boolean): void
  togglePanel(): void
  /** Sets the tree's width, and saves it. */
  setTreeWidth(width: number): void
  /** Notes the folder whose files are on screen, or `null` once none is, and looks at its files again. */
  showFolder(folder: PanelFolder | null): void
  /** Looks at the files of the folder on screen again, as when the window gets the focus. */
  refreshShown(): void
  /** Opens a file in a tab of its own, or keeps it when it is open already. */
  openFile(folder: PanelFolder, path: string): void
  /** Shows the image of an SVG file's tab, or its text. */
  setTabView(key: string, path: string, view: FileView): void
  /**
   * Closes a tab once its edits are saved, or once the user confirms losing
   * them, which they are asked about one tab at a time (see `askNextDiscard`).
   */
  closeTab(key: string, path: string): Promise<void>
  /**
   * Closes the open files of a folder that left Hoot, a worktree Git no
   * longer lists or a removed project's folder, without asking: edits not
   * saved yet are saved first, as they would be a moment later, where the
   * folder is still there. No move made in it is taken back after that, as
   * another worktree may come to its path.
   */
  closeFolderFiles(key: string): void
  confirmDiscard(): void
  /** Keeps the tab, and those the user was to be asked about after it. */
  cancelDiscard(): void
  /** Goes on, once a question was answered, with the next tab whose edits could not be saved. */
  askNextDiscard(): Promise<void>
  /** The text of the editor of the tab `id` changed: by the user, or as the file's new text went in. */
  editorChanged(key: string, id: number, text: string): void
  /** Saves a tab's edits at once, as ⌘S does. */
  saveNow(key: string, path: string): void
  /** Settles a conflict: the user's edits are written over the file, or the file's text is taken. */
  resolveConflict(key: string, path: string, keep: 'mine' | 'disk'): void
  /** An entry the panel follows changed on disk; `root` is its folder's root. */
  fileChanged(root: string, entry: string): void
  /**
   * Creates an entry named in the tree: an empty file, which opens, or an
   * empty folder for a folder path. Resolves with whether it was created.
   */
  createEntry(folder: PanelFolder, entry: string): Promise<boolean>
  /**
   * Creates an empty Markdown file at the top of a folder, named as one that
   * has no title yet, with a number while another file or an open tab has
   * that name (see `fileNames`). Resolves with its path, or with `null` when
   * it could not be created, which a toast says.
   */
  createMarkdown(folder: PanelFolder): Promise<string | null>
  /**
   * Renames an entry, and the tabs of its files with it, which keep their
   * edits. Resolves with whether it was renamed; a toast says why not.
   */
  renameEntry(folder: PanelFolder, from: string, to: string): Promise<boolean>
  /** Gives the tabs of files whose paths changed their new paths: `renames` maps old paths to new. */
  renameTabs(key: string, renames: ReadonlyMap<string, string>): void
  /** Opens the dialog that renames a file; not for one outside the folder, which stays as it is named. */
  startRenaming(folder: PanelFolder, path: string): void
  /**
   * Gives the file being renamed the name typed, which its dialog closes
   * with (see `renamedFile`); it stays open for another name when the file
   * cannot have that one. `null` keeps the file's name as it was.
   */
  finishRenaming(name: string | null): Promise<void>
  /**
   * Moves entries into another of the folder's folders, with the tabs of
   * their files, which keep their edits; the links and pictures of the
   * folder's Markdown files go on leading where they did. A toast says so,
   * with a button that takes it back, and why an entry did not move. Resolves
   * with those of `moves` that did.
   */
  moveEntries(folder: PanelFolder, moves: readonly EntryMove[]): Promise<readonly EntryMove[]>
  /**
   * Takes back the last move in a folder, once it is over if it is under way,
   * unless the folder's entries changed otherwise since.
   */
  undoMove(folder: PanelFolder): void
  /** Asks the user whether to move entries of a folder, and what is in them, to the Trash. */
  requestDelete(folder: PanelFolder, entries: readonly string[]): void
  /**
   * The user's answer: the entries go to the Trash, and the tabs of their
   * files close, edits and all; or nothing happens.
   */
  answerDelete(confirmed: boolean): void
}

export function isUnsaved(text: OpenText): boolean {
  return text.local !== text.base
}

/** The key the editor of the tab `id` keeps its state under; it changes as the editor starts over. */
export function editStateKey(id: number, generation: number): string {
  return `${id}\0${generation}`
}

function tabKey(key: string, path: string): string {
  return `${key}\0${path}`
}

function contentOf(result: ReadFileResult): TabContent {
  switch (result.kind) {
    case 'text':
      return {
        kind: 'text',
        text: {
          base: result.content,
          local: result.content,
          version: result.version,
          bom: result.bom,
          top: result.top,
          generation: 0,
          saving: false,
          saveError: null,
          conflict: null,
          deleted: false,
        },
      }
    case 'image':
      return {
        kind: 'image',
        url: URL.createObjectURL(new Blob([result.bytes])),
        version: result.version,
      }
    case 'not-text':
      return { kind: 'not-text' }
    case 'too-large':
      return { kind: 'too-large', size: result.size }
    case 'missing':
      return { kind: 'missing' }
    case 'error':
      return { kind: 'error', message: result.message }
  }
}

/** Frees what a tab's content holds once no tab shows it: a picture's bytes. */
function release(content: TabContent): void {
  if (content.kind === 'image') URL.revokeObjectURL(content.url)
}

/** Whether a tab shows the picture just read, unchanged since it was read before. */
function sameImage(content: TabContent, result: ReadFileResult): boolean {
  return (
    content.kind === 'image' &&
    result.kind === 'image' &&
    content.version.mtimeMs === result.version.mtimeMs &&
    content.version.size === result.version.size
  )
}

/** What the panel asks of the editor a tab shows: the text editor, or a Markdown file's preview. */
export interface PanelEditor {
  /** The text it holds. */
  getText(): string
  /** Takes the file's new text in place of its own, as an edit that keeps the caret where it can. */
  takeText(text: string): void
  /**
   * Takes the keyboard focus, unless an open menu or dialog has it: without
   * scrolling, or at the line numbered `line`, for one that has lines.
   */
  focus(line?: number): void
}

let nextTabId = 1
/** How a file opens. */
export interface OpenFileOptions {
  /** Whether its editor takes the keyboard focus. */
  focus: boolean
  /** Whether it is opened from the folder's tree: one that is not open yet opens in the tree's pane. */
  fromTree?: boolean
}

type FileOpener = (folder: PanelFolder, path: string, options: OpenFileOptions) => void

/** How the window opens a file: in a tab among its folder's sessions (see `setFileOpener`). */
let fileOpener: FileOpener = (folder, path) => useFilesStore.getState().openFile(folder, path)

/** Sets how the window opens a file, which the window's store does, as it lays out the tabs. */
export function setFileOpener(opener: FileOpener): void {
  fileOpener = opener
}

/** Opens a file as the window opens one: from the tree, or from a link in a Markdown file. */
export function requestOpenFile(folder: PanelFolder, path: string, options: OpenFileOptions): void {
  fileOpener(folder, path, options)
}

type FileTabsRenamer = (key: string, renames: ReadonlyMap<string, string>) => void

/** How the window renames the tabs of files whose paths changed (see `setFileTabsRenamer`). */
let fileTabsRenamer: FileTabsRenamer = (key, renames) =>
  useFilesStore.getState().renameTabs(key, renames)

/**
 * Sets how the window renames the tabs of files whose paths changed, which
 * the window's store does, as its rows of tabs and its pages name them too.
 */
export function setFileTabsRenamer(renamer: FileTabsRenamer): void {
  fileTabsRenamer = renamer
}

/** The trees of the folders the panel has shown, by folder key. */
const trees = new Map<string, FolderTree>()
/** The editors on screen, by tab key: the shown tabs', one for each file at most. */
const editors = new Map<string, PanelEditor>()
/**
 * How the editors that keep their state while their tab is not shown let it
 * go, by the key they keep it under (see {@link editStateKey}).
 */
const editStateReleases = new Map<string, () => void>()
/** The saves waiting for the end of the wait after an edit, by tab key. */
const autosaves = new Map<string, ReturnType<typeof setTimeout>>()
/** The saves under way, by tab key. */
const saves = new Map<string, Promise<void>>()
/** The tabs whose file changed on disk while they were saved, to look at once they are. */
const checksAfterSave = new Set<string>()
/** When each tab was last edited, by tab key. */
const lastEdits = new Map<string, number>()
/**
 * The tabs whose file is being renamed or moved to the Trash, by tab key:
 * nothing saves them, or looks at their file again, meanwhile.
 */
const held = new Set<string>()
/**
 * How to take back the moves made in each folder, by folder key, the last one
 * last, also one under way: none from before its entries changed otherwise.
 */
const undos = new Map<string, (() => void)[]>()
/** The last move in each folder, or the taking back of one, by folder key: each waits for the one before it. */
const lastMoves = new Map<string, Promise<unknown>>()
/** The entries last followed, so that the same ones are not asked for again. */
let watched = ''
/** The tab whose editor takes the keyboard focus once it is on screen, and at which line, where one is given. */
let focusPending: { at: string; line?: number } | null = null

/** The tree of a folder, made the first time the panel shows the folder. */
export function folderTree(folder: PanelFolder): FolderTree {
  const key = folderKey(folder)
  let tree = trees.get(key)
  if (tree === undefined) {
    tree = new FolderTree(folder, {
      onExpandedChange: () => followShownEntries(),
      create: (entry) => useFilesStore.getState().createEntry(folder, entry),
      rename: (from, to) => useFilesStore.getState().renameEntry(folder, from, to),
      move: (moves) => useFilesStore.getState().moveEntries(folder, moves),
      refused: (naming, entry, message) =>
        toast.error(namingFailure(naming, entry), { description: message }),
    })
    trees.set(key, tree)
  }
  return tree
}

/** What a toast says when a name typed into the tree could not be taken. */
function namingFailure(naming: Naming, entry: string): string {
  const t = messages()
  switch (naming) {
    case 'file':
      return t.files.couldNotCreateFile
    case 'folder':
      return t.files.couldNotCreateFolder
    case 'rename':
      return t.files.couldNotRename(entryName(entry))
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * The path of the file that the tab `id` of a folder shows, as it is now:
 * renaming the file changes it. `undefined` once the tab is closed.
 */
export function pathOfTab(key: string, id: number): string | undefined {
  return useFilesStore.getState().folders[key]?.tabs.find((tab) => tab.id === id)?.path
}

/** Notes the editor of a tab shown, which takes a file's new text as an edit. */
export function registerEditor(key: string, path: string, editor: PanelEditor): () => void {
  const at = tabKey(key, path)
  editors.set(at, editor)
  if (focusPending?.at === at) {
    const { line } = focusPending
    focusPending = null
    editor.focus(line)
  }
  return () => {
    if (editors.get(at) === editor) editors.delete(at)
  }
}

/** Gives the keyboard focus to a tab's editor, now or once it is on screen, at `line` where one is given. */
export function focusEditor(key: string, path: string, line?: number): void {
  const at = tabKey(key, path)
  const editor = editors.get(at)
  if (editor === undefined) {
    focusPending = { at, line }
    return
  }
  focusPending = null
  editor.focus(line)
}

/**
 * Gives the keyboard focus to the editor a tab shows next, once it is on
 * screen: the one that takes the place of the editor shown now, as when the
 * tab switches between a file's preview and its text.
 */
export function focusNextEditor(key: string, path: string): void {
  focusPending = { at: tabKey(key, path) }
}

/**
 * Notes how an editor that keeps its state while its tab is not shown lets
 * it go, once the tab no longer needs it: `stateKey` is its edit state key.
 */
export function keepEditState(stateKey: string, letGo: () => void): void {
  editStateReleases.set(stateKey, letGo)
}

/** The language the text editor highlights a file as, by its name. */
function languageOf(path: string): string {
  return getFiletypeFromFileName(entryName(path))
}

/** Frees the state the editor of the tab `id` kept under `generation`, once it no longer shows. */
function forgetEditState(id: number, generation: number): void {
  const stateKey = editStateKey(id, generation)
  setTimeout(() => {
    EditStateManager.clear('file', stateKey)
    const letGo = editStateReleases.get(stateKey)
    editStateReleases.delete(stateKey)
    letGo?.()
  }, 0)
}

/** Runs a move in a folder, or the taking back of one, once those before it are over. */
function inTurn<T>(key: string, work: () => Promise<T>): Promise<T> {
  const turn = (lastMoves.get(key) ?? Promise.resolve()).then(work)
  lastMoves.set(
    key,
    turn.catch(() => undefined),
  )
  return turn
}

function clearAutosave(key: string, path: string): void {
  const at = tabKey(key, path)
  clearTimeout(autosaves.get(at))
  autosaves.delete(at)
}

/**
 * Holds the tabs of a folder's files `paths` (see {@link held}): their
 * waiting saves are called off, and the saves under way are waited for.
 */
async function hold(key: string, paths: readonly string[]): Promise<void> {
  for (const path of paths) {
    clearAutosave(key, path)
    held.add(tabKey(key, path))
  }
  await Promise.all(paths.map((path) => saves.get(tabKey(key, path))?.catch(() => undefined)))
}

/**
 * Follows the entries of the folder on screen, its open files and its
 * expanded folders, in place of what was followed before.
 */
function followShownEntries(): void {
  const { shown, folders } = useFilesStore.getState()
  const files = shown === null ? undefined : folders[shown]
  const entries =
    files === undefined
      ? []
      : [
          ...(trees.get(shown!)?.expandedFolders() ?? []),
          ...files.tabs.map((tab) => tab.path),
        ].toSorted()
  const request = JSON.stringify([shown, entries])
  if (request === watched) return
  watched = request
  api.watchFiles(files?.folder ?? null, entries)
}

export const useFilesStore = create<FilesState>()((set, get) => {
  /** The tabs that wait for the answer about another one (see `discarding`), by folder key and id. */
  const toAskAbout: { key: string; id: number }[] = []

  /** The tab of `path` in the folder, if it is still the one with `id`. */
  const findTab = (key: string, path: string, id?: number): FileTab | undefined => {
    const tab = get().folders[key]?.tabs.find((candidate) => candidate.path === path)
    return tab !== undefined && (id === undefined || tab.id === id) ? tab : undefined
  }

  const changeTab = (key: string, path: string, id: number, change: (tab: FileTab) => FileTab) =>
    set((state) => {
      const files = state.folders[key]
      if (files === undefined) return state
      let changed = false
      const tabs = files.tabs.map((tab) => {
        if (tab.path !== path || tab.id !== id) return tab
        changed = true
        return change(tab)
      })
      return changed ? { folders: { ...state.folders, [key]: { ...files, tabs } } } : state
    })

  const changeText = (
    key: string,
    path: string,
    id: number,
    change: (text: OpenText) => OpenText,
  ) =>
    changeTab(key, path, id, (tab) =>
      tab.content.kind === 'text'
        ? { ...tab, content: { kind: 'text', text: change(tab.content.text) } }
        : tab,
    )

  const load = async (folder: PanelFolder, path: string, id: number): Promise<void> => {
    const result = await api.readFile(folder, path)
    // Renamed meanwhile, it is read again by its new name.
    const now = pathOfTab(folderKey(folder), id)
    if (now !== undefined && now !== path) return load(folder, now, id)
    const tooLong = result.kind === 'text' && result.content.length > MARKDOWN_PREVIEW_MAX_LENGTH
    changeTab(folderKey(folder), path, id, (tab) => ({
      ...tab,
      view: tab.view === 'preview' && tooLong ? null : tab.view,
      content: contentOf(result),
    }))
  }

  const scheduleSave = (key: string, path: string) => {
    clearAutosave(key, path)
    const at = tabKey(key, path)
    autosaves.set(
      at,
      setTimeout(() => {
        autosaves.delete(at)
        void save(key, path)
      }, AUTOSAVE_DELAY_MS),
    )
  }

  /**
   * Saves a tab's edits, after the save under way if there is one; settles
   * once nothing is left to save, or saving could not go on: the file
   * changed or went away, or writing it failed.
   */
  const save = (key: string, path: string): Promise<void> => {
    clearAutosave(key, path)
    const at = tabKey(key, path)
    const running = saves.get(at)
    if (running !== undefined) return running.then(() => save(key, path))
    const write = writeOnce(key, path)
    if (write === null) return Promise.resolve()
    const saving = write.finally(() => {
      if (saves.get(at) === saving) saves.delete(at)
    })
    saves.set(at, saving)
    return saving
  }

  /** Writes a tab's edits once; `null` when there is nothing it can write. */
  const writeOnce = (key: string, path: string): Promise<void> | null => {
    const files = get().folders[key]
    const tab = findTab(key, path)
    if (files === undefined || tab?.content.kind !== 'text') return null
    const { text } = tab.content
    if (!isUnsaved(text) || text.conflict !== null || text.deleted) return null
    // Saved once its file has its new name, or closed once it went to the Trash.
    if (held.has(tabKey(key, path))) return null
    const { id } = tab
    const content = text.local
    changeText(key, path, id, (current) => ({ ...current, saving: true }))
    return api.writeFile(files.folder, path, content, text.version, text.bom).then(
      async (result) => {
        switch (result.kind) {
          case 'saved':
            changeText(key, path, id, (current) => ({
              ...current,
              base: content,
              version: result.version,
              saving: false,
              saveError: null,
            }))
            break
          case 'changed':
            // Something else changed the file: what it holds now says whether
            // the edits are at odds with that.
            changeText(key, path, id, (current) => ({ ...current, saving: false }))
            checksAfterSave.add(tabKey(key, path))
            break
          case 'missing':
            changeText(key, path, id, (current) => ({
              ...current,
              saving: false,
              deleted: true,
            }))
            break
          case 'error':
            changeText(key, path, id, (current) => ({
              ...current,
              saving: false,
              saveError: result.message,
            }))
            return
        }
        if (checksAfterSave.delete(tabKey(key, path))) await check(key, path)
        // What was typed while it was saved is saved in turn.
        const after = findTab(key, path, id)
        if (after?.content.kind === 'text' && isUnsaved(after.content.text)) {
          scheduleSave(key, path)
        }
      },
      (error: unknown) => {
        changeText(key, path, id, (current) => ({
          ...current,
          saving: false,
          saveError: error instanceof Error ? error.message : String(error),
        }))
      },
    )
  }

  /**
   * Gives a tab whose edits were all saved the file's new text: the editor on
   * screen takes it as an edit, which keeps its carets and scroll position;
   * an editor that is not on screen, or cannot take the text so (the text
   * editor when its line breaks are another kind), starts over with it.
   */
  const reload = (
    key: string,
    path: string,
    id: number,
    disk: { content: string; version: FileVersion; bom: boolean },
  ) => {
    changeText(key, path, id, (text) => ({
      ...text,
      base: disk.content,
      version: disk.version,
      bom: disk.bom,
      deleted: false,
    }))
    const editor = editors.get(tabKey(key, path))
    if (editor !== undefined) {
      try {
        editor.takeText(disk.content)
      } catch (error) {
        console.error('Could not take the new text of', path, error)
      }
      if (editor.getText() === disk.content) {
        changeText(key, path, id, (text) => ({ ...text, local: disk.content }))
        return
      }
    }
    const tab = findTab(key, path, id)
    if (tab?.content.kind !== 'text') return
    forgetEditState(id, tab.content.text.generation)
    changeText(key, path, id, (text) => ({
      ...text,
      local: disk.content,
      generation: text.generation + 1,
    }))
  }

  /** Reads a tab's file again, after it changed on disk, and does what that comes to. */
  const check = async (key: string, path: string): Promise<void> => {
    const files = get().folders[key]
    const tab = findTab(key, path)
    // A file being read is read as it is now anyway; one being renamed or
    // moved to the Trash is looked at once that is done.
    if (files === undefined || tab === undefined || tab.content.kind === 'loading') return
    if (held.has(tabKey(key, path))) return
    if (tab.content.kind === 'text' && tab.content.text.saving) {
      checksAfterSave.add(tabKey(key, path))
      return
    }
    const { id } = tab
    const result = await api.readFile(files.folder, path)
    const current = findTab(key, path, id)
    if (current === undefined || held.has(tabKey(key, path))) return
    if (current.content.kind !== 'text') {
      // A picture, or a file the tab could not show, is shown as it is now:
      // a picture only once it changed.
      if (current.content.kind !== 'loading' && !sameImage(current.content, result)) {
        changeTab(key, path, id, (stale) => ({ ...stale, content: contentOf(result) }))
        release(current.content)
      }
      return
    }
    const { text } = current.content
    if (text.saving) {
      checksAfterSave.add(tabKey(key, path))
      return
    }
    switch (result.kind) {
      case 'text': {
        const disk = { content: result.content, version: result.version, bom: result.bom }
        if (text.conflict !== null) {
          // Still at odds with the edits, or no longer: the file now holds them.
          changeText(key, path, id, (stale) =>
            disk.content === stale.local
              ? { ...stale, base: disk.content, version: disk.version, conflict: null }
              : { ...stale, conflict: { disk: disk.content, version: disk.version } },
          )
          return
        }
        switch (diskChange(text, disk.content)) {
          case 'unchanged':
          case 'caught-up':
            changeText(key, path, id, (stale) => ({
              ...stale,
              base: disk.content,
              version: disk.version,
              bom: disk.bom,
              deleted: false,
            }))
            return
          case 'reload':
            reload(key, path, id, disk)
            return
          case 'conflict': {
            // Not while the user is typing: once they pause, it is looked at again.
            const sinceEdit = Date.now() - (lastEdits.get(tabKey(key, path)) ?? 0)
            if (sinceEdit < CONFLICT_TYPING_DELAY_MS) {
              setTimeout(() => void check(key, path), CONFLICT_TYPING_DELAY_MS - sinceEdit)
              return
            }
            clearAutosave(key, path)
            changeText(key, path, id, (stale) => ({
              ...stale,
              conflict: { disk: disk.content, version: disk.version },
              deleted: false,
            }))
            return
          }
        }
        return
      }
      case 'missing':
        clearAutosave(key, path)
        changeText(key, path, id, (stale) => ({ ...stale, deleted: true }))
        return
      case 'image':
      case 'not-text':
      case 'too-large':
        // A file that is no longer text it can edit, unless it holds edits.
        if (!isUnsaved(text)) {
          changeTab(key, path, id, (stale) => ({ ...stale, content: contentOf(result) }))
        }
        return
      case 'error':
        return
    }
  }

  /** Closes a tab's file, letting go of what it holds. */
  const removeTab = (key: string, path: string, id: number) => {
    const files = get().folders[key]
    const index = files?.tabs.findIndex((tab) => tab.path === path && tab.id === id) ?? -1
    if (files === undefined || index === -1) return
    const removed = files.tabs[index]!
    const tabs = files.tabs.filter((_, at) => at !== index)
    clearAutosave(key, path)
    checksAfterSave.delete(tabKey(key, path))
    lastEdits.delete(tabKey(key, path))
    if (removed.content.kind === 'text') forgetEditState(id, removed.content.text.generation)
    set((state) => ({ folders: { ...state.folders, [key]: { ...files, tabs } } }))
    release(removed.content)
    followShownEntries()
  }

  /** Looks at a folder's files again: its open files, and its expanded folders. */
  const refresh = (key: string) => {
    for (const tab of get().folders[key]?.tabs ?? []) void check(key, tab.path)
    trees.get(key)?.refreshExpanded()
  }

  /** The paths of a folder's open files in the entries `entries`, or in a folder among them. */
  const openPathsIn = (key: string, entries: readonly string[]): string[] =>
    (get().folders[key]?.tabs ?? [])
      .map((tab) => tab.path)
      .filter((path) => entries.some((entry) => isInEntry(path, entry)))

  /** Lets go of held tabs: their edits are saved in turn, and their files looked at again. */
  const unhold = (key: string, paths: readonly string[]) => {
    for (const path of paths) {
      held.delete(tabKey(key, path))
      const tab = findTab(key, path)
      if (tab?.content.kind === 'text' && isUnsaved(tab.content.text)) scheduleSave(key, path)
      void check(key, path)
    }
  }

  /**
   * Moves entries of a folder, and gives the tabs of their files their new
   * paths. The folder's open Markdown files, whose links it may change, are
   * saved before and show their new text after. `earlier` is what an earlier
   * move changed in them, for one that takes it back.
   */
  const move = async (
    folder: PanelFolder,
    moves: readonly EntryMove[],
    earlier: readonly AddressChanges[],
  ): Promise<{ moved: EntryMove[]; changed: AddressChanges[] }> => {
    const key = folderKey(folder)
    const t = messages()
    const failed: { entry: string; message: string }[] = []
    const asked = moves.filter(({ from, to }) => {
      // The tab of a file that is gone keeps its name and its text.
      const taken = openPathsIn(key, [from])
        .map((path) => renamedPath(path, from, to)!)
        .find((path) => findTab(key, path) !== undefined)
      if (taken !== undefined) failed.push({ entry: from, message: t.files.exists(taken) })
      return taken === undefined
    })
    const going = openPathsIn(
      key,
      asked.map(({ from }) => from),
    )
    const documents = (get().folders[key]?.tabs ?? [])
      .map((tab) => tab.path)
      .filter((path) => isMarkdownPath(path) && !isOutsidePath(path))
    const paths = [...new Set([...going, ...documents])]
    await Promise.all(paths.map((path) => save(key, path)))
    await hold(key, paths)
    const result = await api
      .moveEntries(folder, asked, earlier)
      .catch((error: unknown) => ({ kind: 'error' as const, message: errorMessage(error) }))
    failed.push(
      ...(result.kind === 'error'
        ? asked.map(({ from }) => ({ entry: from, message: result.message }))
        : result.failed),
    )
    const stayed = new Set(failed.map(({ entry }) => entry))
    const moved = asked.filter(({ from }) => !stayed.has(from))
    const renames = new Map<string, string>()
    for (const path of going) {
      const to = moved.map((entry) => renamedPath(path, entry.from, entry.to)).find(Boolean)
      if (to) renames.set(path, to)
    }
    for (const path of paths) held.delete(tabKey(key, path))
    if (renames.size > 0) fileTabsRenamer(key, renames)
    unhold(
      key,
      paths.map((path) => renames.get(path) ?? path),
    )
    const [first] = failed
    if (first !== undefined) {
      const title =
        failed.length === 1
          ? t.files.couldNotMove(entryName(first.entry))
          : t.files.couldNotMoveItems(failed.length)
      toast.error(title, { description: first.message })
    }
    if (result.kind === 'error') return { moved, changed: [] }
    if (result.unchanged.length > 0) {
      const named = result.unchanged.slice(0, FILES_NAMED).join(t.common.listComma)
      toast.warning(t.files.couldNotUpdateLinks, {
        description: result.unchanged.length > FILES_NAMED ? `${named}…` : named,
      })
    }
    return { moved, changed: result.changed }
  }

  /**
   * Moves entries of a folder to the Trash, then closes the tabs of the
   * files that went with them, without saving them; says which entries did
   * not go, whose tabs stay.
   */
  const trash = async (folder: PanelFolder, entries: readonly string[]): Promise<void> => {
    const key = folderKey(folder)
    undos.delete(key)
    const paths = openPathsIn(key, entries)
    await hold(key, paths)
    const result = await api
      .trashEntries(folder, [...entries])
      .catch((error: unknown) => ({ kind: 'error' as const, message: errorMessage(error) }))
    const failed =
      result.kind === 'error'
        ? entries.map((entry) => ({ entry, message: result.message }))
        : result.failed
    const kept = new Set(failed.map((failure) => failure.entry))
    const trashed = entries.filter((entry) => !kept.has(entry))
    const gone = new Set(paths.filter((path) => trashed.some((entry) => isInEntry(path, entry))))
    for (const path of gone) {
      held.delete(tabKey(key, path))
      const tab = findTab(key, path)
      if (tab !== undefined) removeTab(key, path, tab.id)
    }
    unhold(
      key,
      paths.filter((path) => !gone.has(path)),
    )
    const tree = trees.get(key)
    for (const parent of new Set(entries.map(parentPath))) tree?.refresh(parent)
    const [first] = failed
    if (first === undefined) return
    const title =
      failed.length === 1
        ? messages().files.couldNotTrash(entryName(first.entry), trashNameOf(folder))
        : messages().files.couldNotTrashItems(failed.length, trashNameOf(folder))
    toast.error(title, { description: first.message })
  }

  return {
    layout: { open: true, treeWidth: FILE_TREE_WIDTH.default },
    shown: null,
    folders: {},
    discarding: null,
    deleting: null,
    renaming: null,

    setLayout(layout) {
      set({ layout })
    },

    setPanelOpen(open) {
      if (get().layout.open === open) return
      set((state) => ({ layout: { ...state.layout, open } }))
      api.setFilePanelOpen(open)
    },

    togglePanel() {
      get().setPanelOpen(!get().layout.open)
    },

    setTreeWidth(width) {
      const within = fileTreeWidthWithin(width)
      if (within === get().layout.treeWidth) return
      set((state) => ({ layout: { ...state.layout, treeWidth: within } }))
      api.setFileTreeWidth(within)
    },

    showFolder(folder) {
      const key = folder === null ? null : folderKey(folder)
      if (key === get().shown) return
      set((state) => ({
        shown: key,
        folders:
          folder === null || key === null || state.folders[key] !== undefined
            ? state.folders
            : { ...state.folders, [key]: { folder, tabs: [] } },
      }))
      if (folder !== null && key !== null) {
        // That row is of no folder a tree could show.
        if (key !== CHAT_TABS) folderTree(folder)
        refresh(key)
      }
      followShownEntries()
    },

    refreshShown() {
      const { shown } = get()
      if (shown !== null) refresh(shown)
    },

    openFile(folder, path) {
      if (path === '' || isFolderPath(path)) return
      const key = folderKey(folder)
      const files = get().folders[key] ?? { folder, tabs: [] }
      if (files.tabs.some((tab) => tab.path === path)) return
      const tab: FileTab = {
        id: nextTabId++,
        path,
        view: formattedView(path),
        content: { kind: 'loading' },
      }
      set((state) => ({
        folders: { ...state.folders, [key]: { folder, tabs: [...files.tabs, tab] } },
      }))
      void load(folder, path, tab.id)
      followShownEntries()
    },

    setTabView(key, path, view) {
      const tab = findTab(key, path)
      if (tab === undefined || tab.view === null || tab.view === view) return
      // A Markdown file's preview and its text editor each keep their own
      // state: the one shown starts over with the text as it is now, which
      // the other may have changed.
      const startsOver = tab.view === 'preview' || view === 'preview'
      if (startsOver && tab.content.kind === 'text') {
        forgetEditState(tab.id, tab.content.text.generation)
      }
      changeTab(key, path, tab.id, (stale) =>
        startsOver && stale.content.kind === 'text'
          ? {
              ...stale,
              view,
              content: {
                kind: 'text',
                text: { ...stale.content.text, generation: stale.content.text.generation + 1 },
              },
            }
          : { ...stale, view },
      )
    },

    async closeTab(key, path) {
      const tab = findTab(key, path)
      if (tab === undefined) return
      const { id } = tab
      if (tab.content.kind === 'text' && isUnsaved(tab.content.text)) {
        await save(key, path)
        let after = findTab(key, path, id)
        // What was typed while it was saved is saved too, unless saving stopped.
        if (
          after?.content.kind === 'text' &&
          isUnsaved(after.content.text) &&
          after.content.text.conflict === null &&
          !after.content.text.deleted &&
          after.content.text.saveError === null
        ) {
          await save(key, path)
          after = findTab(key, path, id)
        }
        if (after === undefined) return
        if (after.content.kind === 'text' && isUnsaved(after.content.text)) {
          if (get().discarding === null) set({ discarding: { key, path } })
          else toAskAbout.push({ key, id })
          return
        }
      }
      removeTab(key, path, id)
    },

    closeFolderFiles(key) {
      undos.delete(key)
      const files = get().folders[key]
      if (files === undefined || files.tabs.length === 0) return
      for (const tab of files.tabs) {
        if (tab.content.kind === 'text' && isUnsaved(tab.content.text)) void save(key, tab.path)
        clearAutosave(key, tab.path)
        checksAfterSave.delete(tabKey(key, tab.path))
        lastEdits.delete(tabKey(key, tab.path))
        if (tab.content.kind === 'text') forgetEditState(tab.id, tab.content.text.generation)
      }
      set((state) => ({
        folders: { ...state.folders, [key]: { ...files, tabs: [] } },
        discarding: state.discarding?.key === key ? null : state.discarding,
      }))
      for (const tab of files.tabs) release(tab.content)
      followShownEntries()
    },

    confirmDiscard() {
      const { discarding } = get()
      set({ discarding: null })
      if (discarding === null) return
      const tab = findTab(discarding.key, discarding.path)
      if (tab !== undefined) removeTab(discarding.key, discarding.path, tab.id)
    },

    cancelDiscard() {
      toAskAbout.length = 0
      set({ discarding: null })
    },

    async askNextDiscard() {
      while (get().discarding === null && toAskAbout.length > 0) {
        const { key, id } = toAskAbout.shift()!
        const path = pathOfTab(key, id)
        if (path !== undefined) await get().closeTab(key, path)
      }
    },

    editorChanged(key, id, text) {
      const tab = get().folders[key]?.tabs.find((candidate) => candidate.id === id)
      if (tab?.content.kind !== 'text') return
      const { path } = tab
      const current = tab.content.text
      if (text === current.local) return
      // Taking the file's new text is no edit: the text then matches the file.
      const edited = text !== current.base
      changeTab(key, path, tab.id, (stale) =>
        stale.content.kind !== 'text'
          ? stale
          : {
              ...stale,
              content: { kind: 'text', text: { ...stale.content.text, local: text } },
            },
      )
      if (edited) {
        lastEdits.set(tabKey(key, path), Date.now())
        scheduleSave(key, path)
      } else {
        clearAutosave(key, path)
      }
    },

    saveNow(key, path) {
      void save(key, path)
    },

    resolveConflict(key, path, keep) {
      const tab = findTab(key, path)
      if (tab?.content.kind !== 'text' || tab.content.text.conflict === null) return
      const { id } = tab
      const { conflict, generation } = tab.content.text
      if (keep === 'disk') {
        forgetEditState(id, generation)
        changeText(key, path, id, (text) => ({
          ...text,
          base: conflict.disk,
          local: conflict.disk,
          version: conflict.version,
          conflict: null,
          generation: text.generation + 1,
        }))
        return
      }
      // The edits are written over the file as it is now.
      changeText(key, path, id, (text) => ({
        ...text,
        base: conflict.disk,
        version: conflict.version,
        conflict: null,
      }))
      void save(key, path)
    },

    fileChanged(root, entry) {
      // A folder's key is its root.
      if (get().folders[root] === undefined) return
      if (entry === '' || isFolderPath(entry)) trees.get(root)?.refresh(entry)
      else void check(root, entry)
    },

    async createEntry(folder, entry) {
      undos.delete(folderKey(folder))
      const result = await api
        .createEntry(folder, entry)
        .catch((error: unknown) => ({ kind: 'error' as const, message: errorMessage(error) }))
      if (result.kind === 'created') {
        if (!isFolderPath(entry)) {
          // The keyboard stays with the name of the next one, which may be typed by now.
          const focus = trees.get(folderKey(folder))?.isNamingNewEntry !== true
          requestOpenFile(folder, entry, { focus, fromTree: true })
        }
        return true
      }
      toast.error(namingFailure(isFolderPath(entry) ? 'folder' : 'file', entry), {
        description:
          result.kind === 'exists' ? messages().files.exists(shownPath(entry)) : result.message,
      })
      return false
    },

    async createMarkdown(folder) {
      const t = messages().files
      const name = `${t.untitled}.md`
      try {
        for (const path of fileNames(name)) {
          // The tab of a file that is gone, as one renamed in Finder, keeps its
          // name and its text.
          if (findTab(folderKey(folder), path) !== undefined) continue
          const result = await api.createEntry(folder, path)
          if (result.kind === 'created') return path
          if (result.kind === 'error') throw new Error(result.message)
        }
        throw new Error(t.tooManyNamed(name))
      } catch (error) {
        toast.error(t.couldNotCreateFile, { description: errorMessage(error) })
        return null
      }
    },

    async renameEntry(folder, from, to) {
      const key = folderKey(folder)
      undos.delete(key)
      const paths = openPathsIn(key, [from])
      const renames = new Map(paths.map((path) => [path, renamedPath(path, from, to)!]))
      // The tab of a file that is gone keeps its name and its text.
      const taken = [...renames.values()].find((path) => findTab(key, path) !== undefined)
      if (taken !== undefined) {
        toast.error(namingFailure('rename', from), { description: messages().files.exists(taken) })
        return false
      }
      await hold(key, paths)
      const result = await api
        .renameEntry(folder, from, to)
        .catch((error: unknown) => ({ kind: 'error' as const, message: errorMessage(error) }))
      if (result.kind !== 'renamed') {
        unhold(key, paths)
        const description =
          result.kind === 'exists'
            ? messages().files.exists(shownPath(to))
            : result.kind === 'missing'
              ? messages().files.gone(shownPath(from))
              : result.message
        toast.error(namingFailure('rename', from), { description })
        return false
      }
      for (const path of paths) held.delete(tabKey(key, path))
      if (renames.size > 0) fileTabsRenamer(key, renames)
      unhold(key, [...renames.values()])
      return true
    },

    async moveEntries(folder, moves) {
      const key = folderKey(folder)
      const t = messages()
      const moving = inTurn(key, () => move(folder, moves, []))
      let shown: string | number | null = null
      let takenBack = false
      const forgetUndo = () =>
        undos.set(key, undos.get(key)?.filter((other) => other !== undo) ?? [])
      const undo = () => {
        if (takenBack) return
        takenBack = true
        forgetUndo()
        if (shown !== null) toast.dismiss(shown)
        void inTurn(key, async () => {
          const { moved, changed } = await moving
          const back = moved.map(({ from, to }) => ({ from: to, to: from }))
          await folderTree(folder).moveEntries(back, async (entries) => {
            const taken = await move(folder, entries, changed)
            if (taken.moved.length > 0) toast.info(t.files.movedBack)
            return taken.moved
          })
        })
      }
      undos.set(key, [...(undos.get(key) ?? []), undo])
      const { moved, changed } = await moving
      const [first] = moved
      if (first === undefined) forgetUndo()
      if (first === undefined || takenBack) return moved
      const into = parentPath(first.to)
      const others = changed.filter(
        ({ document }) => !moved.some(({ to }) => isInEntry(document, to)),
      )
      shown = toast.info(into === '' ? t.files.movedToTop : t.files.movedTo(shownPath(into)), {
        icon: createElement(Icon, { icon: FolderInputIcon }),
        description: others.length > 0 ? t.files.linksUpdated(others.length) : undefined,
        action: { label: t.common.undo, onClick: undo },
      })
      return moved
    },

    undoMove(folder) {
      undos.get(folderKey(folder))?.at(-1)?.()
    },

    renameTabs(key, renames) {
      const files = get().folders[key]
      if (files === undefined) return
      let changed = false
      const tabs = files.tabs.map((tab): FileTab => {
        const to = renames.get(tab.path)
        if (to === undefined) return tab
        changed = true
        const from = tab.path
        const [before, after] = [tabKey(key, from), tabKey(key, to)]
        clearAutosave(key, from)
        if (checksAfterSave.delete(before)) checksAfterSave.add(after)
        const edited = lastEdits.get(before)
        lastEdits.delete(before)
        if (edited !== undefined) lastEdits.set(after, edited)
        if (focusPending?.at === before) focusPending = { ...focusPending, at: after }
        const text = tab.content.kind === 'text' ? tab.content.text : null
        // A file that shows otherwise by its new name, as one named `.md` now, shows so.
        let view = formattedView(from) === formattedView(to) ? tab.view : formattedView(to)
        if (
          view === 'preview' &&
          text !== null &&
          text.local.length > MARKDOWN_PREVIEW_MAX_LENGTH
        ) {
          view = null
        }
        if (text === null) return { ...tab, path: to, view }
        // Its editor goes on, with its caret and its undo history, unless the
        // text shows otherwise now or is in another language: a new one then
        // takes the text.
        const startsOver = view !== tab.view || languageOf(from) !== languageOf(to)
        if (startsOver) forgetEditState(tab.id, text.generation)
        const generation = startsOver ? text.generation + 1 : text.generation
        return {
          ...tab,
          path: to,
          view,
          content: { kind: 'text', text: { ...text, deleted: false, generation } },
        }
      })
      if (!changed) return
      set((state) => {
        const discarding = state.discarding
        const renamed = discarding?.key === key ? renames.get(discarding.path) : undefined
        return {
          folders: { ...state.folders, [key]: { ...files, tabs } },
          discarding: renamed === undefined ? discarding : { key, path: renamed },
        }
      })
      followShownEntries()
    },

    startRenaming(folder, path) {
      if (!isOutsidePath(path)) set({ renaming: { folder, path } })
    },

    async finishRenaming(name) {
      const { renaming } = get()
      if (renaming === null) return
      if (name !== null) {
        const { folder, path } = renaming
        const to = renamedFile(path, name)
        if (to === null) {
          toast.error(namingFailure('rename', path), {
            description: messages().files.notFileName(name.trim()),
          })
          return
        }
        if (to !== path) {
          if (!(await get().renameEntry(folder, path, to))) return
          void trees.get(folderKey(folder))?.follow(path, to)
        }
      }
      if (get().renaming === renaming) set({ renaming: null })
    },

    requestDelete(folder, entries) {
      const outermost = outermostEntries(entries.filter((entry) => entry !== ''))
      if (outermost.length === 0) return
      set({ deleting: { key: folderKey(folder), folder, entries: outermost } })
    },

    answerDelete(confirmed) {
      const { deleting } = get()
      set({ deleting: null })
      if (deleting !== null && confirmed) void trash(deleting.folder, deleting.entries)
    },
  }
})

// The entries the panel follows report their changes here.
api.onFilesChanged((root, entry) => useFilesStore.getState().fileChanged(root, entry))

// Edits still waiting to be saved as the window closes, as when Hoot quits,
// are written then. The main process writes them after the page is gone.
window.addEventListener('beforeunload', () => {
  for (const files of Object.values(useFilesStore.getState().folders)) {
    for (const tab of files.tabs) {
      if (tab.content.kind !== 'text') continue
      const { text } = tab.content
      if (!isUnsaved(text) || text.conflict !== null || text.deleted || text.saving) continue
      void api.writeFile(files.folder, tab.path, text.local, text.version, text.bom)
    }
  }
})
