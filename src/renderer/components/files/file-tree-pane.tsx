import {
  CornerDownLeftIcon,
  Delete02Icon,
  Edit03Icon,
  Eraser01Icon,
  FilePlusIcon,
  FolderPlusIcon,
} from '@hugeicons/core-free-icons'
import { FileTree } from '@pierre/trees/react'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { folderAt, isFolderPath, type PanelFolder } from '../../../shared/files'
import { folderName } from '../../../shared/paths'
import { api } from '../../lib/api'
import { fileTreeShortcut } from '../../lib/file-tree-shortcuts'
import { useMessages } from '../../lib/messages'
import { listedProject } from '../../lib/sidebar-project'
import { placeBranch, useAppStore } from '../../store/app-store'
import { folderTree, requestOpenFile, useFilesStore } from '../../store/files-store'
import { Icon } from '../icon'
import { ProjectGlyph } from '../project-glyph'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuTrigger,
} from '../ui/context-menu'
import { useComputers } from '../use-sidebar-project'
import { EntryLocationItems } from './file-menus'
import { FileTreeToolbar } from './file-tree-toolbar'

/**
 * The tree's colors and type, through the variables it offers for them: the
 * window's background and text, in the interface's font, with a faint shade
 * under the pointer, a stronger one on the selected row, and the focus ring
 * at half strength, as elsewhere in Hoot. Its rows have the corners of the
 * sidebar's, and stand 8px from its sides as those do, so that their icons and
 * names line up as they do there.
 */
export const TREE_STYLE = {
  '--trees-bg-override': 'var(--background)',
  '--trees-fg-override': 'var(--foreground)',
  '--trees-fg-muted-override': 'var(--muted-foreground)',
  '--trees-bg-muted-override': 'color-mix(in oklab, var(--foreground) 5%, transparent)',
  '--trees-selected-bg-override': 'color-mix(in oklab, var(--foreground) 9%, transparent)',
  '--trees-selected-fg-override': 'var(--foreground)',
  '--trees-selected-focused-border-color-override': 'transparent',
  '--trees-accent-override': 'var(--ring)',
  '--trees-focus-ring-color-override': 'color-mix(in oklab, var(--ring) 50%, transparent)',
  '--trees-border-color-override': 'var(--border)',
  '--trees-indent-guide-bg-override': 'var(--border)',
  '--trees-font-family-override': "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
  '--trees-font-size-override': '13px',
  '--trees-padding-inline-override': '8px',
  '--trees-border-radius-override': 'var(--radius)',
} as CSSProperties

/**
 * The entry of the tree an event happened on, by its path, from the row it
 * reached first on its way out of the tree's shadow root: a part of a row
 * that shows several folders as one, a row, or a folder's row kept at the
 * top while its entries scroll. `''`, the folder itself, when it happened on
 * no row.
 */
function entryAt(event: Event): string {
  for (const target of event.composedPath()) {
    if (!(target instanceof HTMLElement)) continue
    const path =
      target.dataset.itemFlattenedSubitem ??
      target.dataset.itemPath ??
      target.dataset.fileTreeStickyPath
    if (path !== undefined && path !== '') return path
  }
  return ''
}

/** The field of a row that takes a name, if an event happened in one. */
function nameField(event: Event): HTMLInputElement | null {
  for (const target of event.composedPath()) {
    if (target instanceof HTMLInputElement && target.dataset.itemRenameInput !== undefined) {
      return target
    }
  }
  return null
}

/** Whether an event happened in the field of a row that takes a name. */
function inNameField(event: Event): boolean {
  return nameField(event) !== null
}

/** The keys that say nothing by themselves. */
const MODIFIER_KEYS: ReadonlySet<string> = new Set(['Meta', 'Control', 'Alt', 'Shift'])

/** The type of the entries dragged from the tree, which nothing but the tree takes. */
const DRAGGED_ENTRIES = 'application/x-hoot-entries'

/** Whether entries of the tree are what is dragged. */
function carriesEntries({ dataTransfer }: Pick<DragEvent, 'dataTransfer'>): boolean {
  return dataTransfer?.types.includes(DRAGGED_ENTRIES) === true
}

/**
 * The folder that takes what is dragged where the pointer is, or `null` while
 * the tree scrolls: its rows are not there for the pointer then.
 */
function dropFolder(event: DragEvent): string | null {
  const scrolls = event
    .composedPath()
    .some((target) => target instanceof HTMLElement && target.dataset.isScrolling !== undefined)
  return scrolls ? null : folderAt(entryAt(event))
}

/**
 * While the file panel takes a new width that does not follow the pointer,
 * as when a double click on its edge gives it its default width back, it
 * slides to it as the sidebar does: in 200 ms, at an even pace. The page
 * says when (`data-file-panel-settling`).
 */
export const SETTLING_WIDTH_CLASS =
  'in-data-[file-panel-settling]:transition-[width] in-data-[file-panel-settling]:duration-200 in-data-[file-panel-settling]:ease-linear'

/**
 * What the file panel's tree is of, above it: the icon of the folder's
 * project, its name and the branch checked out in the folder, all on one
 * line, cut off at the end when they do not fit, with the branch smaller and
 * lighter as in the sessions' rows in the sidebar. The icon and the name line
 * up with the icons and the names of the tree's rows. The branch is left out
 * when there is none to tell.
 */
function FolderTitle({ folder: { projectRoot, worktreePath } }: { folder: PanelFolder }) {
  const projects = useAppStore((state) => state.projects)
  const project = listedProject(projects, useComputers(), projectRoot)?.project
  const branch = useAppStore((state) => placeBranch(state, projectRoot, worktreePath))
  return (
    <div className="flex h-11.5 shrink-0 items-center gap-1.5 ps-4 pe-[calc(--spacing(12)+var(--window-controls-width))] text-sm">
      <ProjectGlyph icon={project?.icon ?? null} />
      <span className="min-w-0 truncate">
        <span data-user-text="" data-testid="file-tree-name">
          {project?.name ?? folderName(projectRoot)}
        </span>
        {branch !== null && (
          <span
            className="ms-1.5 text-xs text-muted-foreground"
            data-user-text=""
            data-testid="file-tree-branch"
          >
            {branch}
          </span>
        )}
      </span>
    </div>
  )
}

/**
 * The file panel's tree of a folder, with the icon of the folder's project, its
 * name and branch on one line above it (see {@link FolderTitle}), and its buttons
 * (see {@link FileTreeToolbar}). A click on a file opens it in a tab of its own
 * in the focused pane, or shows it in the pane it is open in, while the tree
 * keeps the keyboard focus; a double click, or ⌘↓ on the file the arrow keys got
 * to (Enter on Windows and Linux), gives its editor the keyboard focus too. A
 * click on no entry leaves none selected. A right click opens the menu of the
 * entry under the pointer, or of the folder itself on no entry: New File and New
 * Folder, in the folder or beside the file, Reveal in Finder (File Explorer on
 * Windows) unless the folder is on another computer, Copy Path, which gives the
 * path there for one that is, and for an entry Rename (also Return on macOS, or
 * F2) and Delete (also ⌘⌫, or Delete on Windows and Linux), which deletes every
 * selected entry when the entry is one of them. An entry can be dragged into
 * another folder, with the others selected when it is one of them: onto the
 * folder's row, which opens after a moment, or that of a file in it, and for the
 * folder itself onto a file at its top, or below the rows; ⌘Z (Ctrl+Z on Windows
 * and Linux) takes the last move back. Its keys are those of the platform's file
 * manager (see `fileTreeShortcut`). It is as wide as the page says
 * (`--file-tree-width`), or as the panel, in a page too narrow for that.
 */
export function FileTreePane({ folder }: { folder: PanelFolder }) {
  const t = useMessages()
  const tree = folderTree(folder)
  const requestDelete = useFilesStore((state) => state.requestDelete)
  const undoMove = useFilesStore((state) => state.undoMove)
  const [menu, setMenu] = useState<{ entry: string; selected: readonly string[] }>({
    entry: '',
    selected: [],
  })
  // A row's field opens once the menu has closed. It takes the keyboard
  // focus, as the dialog of Delete does, so the menu then leaves the focus
  // alone instead of giving it back to the tree.
  const afterMenu = useRef<(() => void) | null>(null)
  const focusTaken = useRef(false)
  const pane = useRef<HTMLDivElement>(null)
  // Whether the pointer was used last, so that the row with the keyboard
  // focus has no ring: unless it is selected, no key acts on it then.
  const pointed = useRef(false)
  /** Whether what is dragged would go in the folder itself, which has no row to show so. */
  const [intoTop, setIntoTop] = useState(false)

  // An editor would otherwise show where it takes what is dragged over it.
  useEffect(() => {
    const refuse = (event: DragEvent) => {
      if (!carriesEntries(event) || pane.current?.contains(event.target as Node)) return
      event.preventDefault()
      event.stopPropagation()
      event.dataTransfer!.dropEffect = 'none'
    }
    const types = ['dragenter', 'dragover', 'drop'] as const
    for (const type of types) window.addEventListener(type, refuse, true)
    return () => {
      for (const type of types) window.removeEventListener(type, refuse, true)
    }
  }, [])

  /** Opens a row's field with `start` once the menu has closed. */
  const openField = (start: () => void) => {
    afterMenu.current = start
    focusTaken.current = true
  }

  /** Opens a file in a tab of its own, or shows it; its editor takes the keyboard focus with `focus`. */
  const open = (entry: string | null, focus: boolean) => {
    if (entry === null || entry === '' || isFolderPath(entry)) return
    requestOpenFile(folder, entry, { focus })
  }

  /** What the menu's Delete deletes: every selected entry when it is one of them, else its own. */
  const menuDeletes =
    menu.selected.length > 1 && menu.selected.includes(menu.entry) ? menu.selected : [menu.entry]

  return (
    <div
      ref={pane}
      className={`relative flex h-full w-(--file-tree-width) min-w-0 flex-col [--file-tree-width:inherit] ${SETTLING_WIDTH_CLASS}`}
      data-testid="file-tree-pane"
    >
      {/* The panel's part of the window's top row, which drags the window. */}
      <div className="absolute inset-x-0 top-0 h-11.5 [app-region:drag]" />
      <FolderTitle folder={folder} />
      <FileTreeToolbar folder={folder} />
      <ContextMenu
        onOpenChange={(menuOpen) => {
          if (!menuOpen) return
          afterMenu.current = null
          focusTaken.current = false
        }}
        onOpenChangeComplete={(menuOpen) => {
          if (menuOpen) return
          const action = afterMenu.current
          afterMenu.current = null
          action?.()
        }}
      >
        <ContextMenuTrigger
          className="relative min-h-0 flex-1"
          onContextMenu={(event) => {
            // The field of a row that takes a name has no menu.
            if (inNameField(event.nativeEvent)) {
              event.preventBaseUIHandler()
              return
            }
            setMenu({ entry: entryAt(event.nativeEvent), selected: tree.model.getSelectedPaths() })
          }}
          onPointerDownCapture={() => {
            pointed.current = true
          }}
          onClick={(event) => {
            // A click that adds to the selection or makes a range of it opens nothing.
            if (event.metaKey || event.ctrlKey || event.shiftKey) return
            if (inNameField(event.nativeEvent)) return
            const entry = entryAt(event.nativeEvent)
            if (entry === '') tree.select(null)
            else open(entry, false)
          }}
          onDoubleClick={(event) => {
            if (!inNameField(event.nativeEvent)) open(entryAt(event.nativeEvent), true)
          }}
          onFocus={(event) => {
            const field = nameField(event.nativeEvent)
            if (field !== null) tree.readyNameField(field)
            // As when Escape closed a menu, which gives a row the focus back, ring and all.
            const [taker] = event.nativeEvent.composedPath()
            if (taker instanceof Element && taker.matches(':focus-visible')) pointed.current = false
          }}
          // The keys are taken before the tree gets them: it would take ⌘↓
          // for ↓, and Return for closing the field that Return opens.
          onKeyDownCapture={(event) => {
            if (inNameField(event.nativeEvent)) return
            const shortcut = fileTreeShortcut(event.nativeEvent, api.primaryModifier)
            if (shortcut === null) {
              if (!MODIFIER_KEYS.has(event.key)) pointed.current = false
              return
            }
            const selected = tree.model.getSelectedPaths()
            const focused =
              pointed.current && selected.length === 0 ? null : tree.model.getFocusedPath()
            if (shortcut === 'undo') {
              undoMove(folder)
            } else if (shortcut === 'delete') {
              const entries = selected.length > 0 ? selected : focused === null ? [] : [focused]
              if (entries.length > 0) requestDelete(folder, entries)
            } else if (focused !== null) {
              if (shortcut === 'open') open(focused, true)
              else tree.startRenaming(focused)
            }
            event.preventDefault()
            event.stopPropagation()
          }}
          onDragStart={(event) => {
            // Text dragged within the field of a row stays text.
            if (inNameField(event.nativeEvent)) return
            // The tree gives the entry's path as text, which an editor or another app would take.
            event.dataTransfer.clearData()
            event.dataTransfer.setData(DRAGGED_ENTRIES, 'entries')
          }}
          onDragOver={(event) => {
            if (!carriesEntries(event)) return
            const into = dropFolder(event.nativeEvent)
            const takes = into !== null && tree.canDropInto(into)
            event.preventDefault()
            event.dataTransfer.dropEffect = takes ? 'move' : 'none'
            setIntoTop(takes && into === '')
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIntoTop(false)
          }}
          onDrop={(event) => {
            if (!carriesEntries(event)) return
            event.preventDefault()
            setIntoTop(false)
            // What is dropped on a row, the tree has moved by now.
            if (dropFolder(event.nativeEvent) === '') void tree.dropInto('')
          }}
          onDragEnd={() => setIntoTop(false)}
        >
          <FileTree
            model={tree.model}
            className="block size-full"
            style={TREE_STYLE}
            data-testid="file-tree"
          />
          {intoTop && (
            <div
              aria-hidden
              className="pointer-events-none absolute inset-x-2 inset-y-0 rounded-lg bg-foreground/5"
              data-testid="file-tree-drop"
            />
          )}
        </ContextMenuTrigger>
        <ContextMenuContent
          className="w-auto min-w-36"
          // Base UI asks once the menu has played its exit animation.
          finalFocus={() => !focusTaken.current}
        >
          <ContextMenuItem
            onClick={() => openField(() => void tree.startCreating('file', folderAt(menu.entry)))}
            data-testid="file-tree-new-file"
          >
            <Icon icon={FilePlusIcon} />
            {t.files.newFile}
          </ContextMenuItem>
          <ContextMenuItem
            onClick={() => openField(() => void tree.startCreating('folder', folderAt(menu.entry)))}
            data-testid="file-tree-new-folder"
          >
            <Icon icon={FolderPlusIcon} />
            {t.files.newFolder}
          </ContextMenuItem>
          <ContextMenuSeparator />
          <EntryLocationItems folder={folder} entry={menu.entry} testId="file-tree" />
          {menu.entry !== '' && (
            <>
              <ContextMenuSeparator />
              <ContextMenuItem
                onClick={() => {
                  const { entry } = menu
                  openField(() => tree.startRenaming(entry))
                }}
                data-testid="file-tree-rename"
              >
                <Icon icon={Edit03Icon} />
                {t.files.rename}
                <ContextMenuShortcut className="flex items-center">
                  {api.primaryModifier === 'meta' ? (
                    <Icon icon={CornerDownLeftIcon} className="size-3.5" />
                  ) : (
                    'F2'
                  )}
                </ContextMenuShortcut>
              </ContextMenuItem>
              <ContextMenuItem
                variant="destructive"
                onClick={() => {
                  focusTaken.current = true
                  requestDelete(folder, menuDeletes)
                }}
                data-testid="file-tree-delete"
              >
                <Icon icon={Delete02Icon} />
                {t.files.delete}
                <ContextMenuShortcut className="flex items-center">
                  {api.primaryModifier === 'meta' ? (
                    <>
                      ⌘<Icon icon={Eraser01Icon} className="size-3.5" />
                    </>
                  ) : (
                    'Delete'
                  )}
                </ContextMenuShortcut>
              </ContextMenuItem>
            </>
          )}
        </ContextMenuContent>
      </ContextMenu>
    </div>
  )
}
