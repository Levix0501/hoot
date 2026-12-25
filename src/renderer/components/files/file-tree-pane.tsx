import { FileTree } from '@pierre/trees/react'
import {
  CornerDownLeftIcon,
  DeleteIcon,
  FilePlusIcon,
  FolderPlusIcon,
  PencilIcon,
  Trash2Icon,
} from 'lucide-react'
import { useRef, useState, type CSSProperties } from 'react'
import { isFolderPath, parentPath, type PanelFolder } from '../../../shared/files'
import { folderName } from '../../../shared/paths'
import { api } from '../../lib/api'
import { fileTreeShortcut } from '../../lib/file-tree-shortcuts'
import { useMessages } from '../../lib/messages'
import { listedProject } from '../../lib/sidebar-project'
import { placeBranch, useAppStore } from '../../store/app-store'
import { folderTree, requestOpenFile, useFilesStore } from '../../store/files-store'
import { useReview } from '../../store/review-store'
import { PlaceTitle } from '../project-item'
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

/** The folder a new entry goes in from the menu of `entry`: a folder's own, a file's, or the folder itself for `''`. */
function newEntryParent(entry: string): string {
  return entry === '' || isFolderPath(entry) ? entry : parentPath(entry)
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
 * What the file panel's tree is of, above it: the name of the folder's
 * project, on the line of the window's tabs, over the branch checked out in
 * the folder, as the project's row in the sidebar shows its own. It lines up
 * with the icons below. The branch's room stays empty while there is none to
 * tell, and while a panel over the page (see `AreaPanel`) would cover all but
 * its top.
 */
function FolderTitle({ folder: { projectRoot, worktreePath } }: { folder: PanelFolder }) {
  const projects = useAppStore((state) => state.projects)
  const project = listedProject(projects, useComputers(), projectRoot)?.project
  const branch = useAppStore((state) => placeBranch(state, projectRoot, worktreePath))
  const issueOver = useAppStore((state) => state.workPanelIssueId !== null)
  const changesOver = useReview((state) => state.issueId !== null)
  return (
    <div className="flex h-14.25 shrink-0 ps-4 pe-[calc(--spacing(12)+var(--window-controls-width))] pt-[13px] text-sm">
      <PlaceTitle
        name={project?.name ?? folderName(projectRoot)}
        branch={issueOver || changesOver ? null : branch}
        testId="file-tree"
      />
    </div>
  )
}

/**
 * The file panel's tree of a folder, with the names of the folder's project
 * and branch above it (see {@link FolderTitle}). A click on a file opens it
 * in a tab of its own in the focused pane, or shows it in the pane it is open
 * in, while the tree keeps the keyboard focus; a double click, or ⌘↓ on the
 * file the arrow keys got to (Enter on Windows and Linux), gives its editor
 * the keyboard focus too. A right click opens the menu of the entry under the
 * pointer, or of the folder itself on no entry: New File and New Folder, in
 * the folder or beside the file, Reveal in Finder (File Explorer on Windows)
 * unless the folder is on another computer, Copy Path, which gives the path
 * there for one that is, and for an entry Rename (also Return on macOS, or
 * F2) and Delete (also ⌘⌫, or Delete on Windows and Linux), which deletes
 * every selected entry when the entry is one of them. Its keys are those of
 * the platform's file manager (see `fileTreeShortcut`). It is as wide as the
 * page says (`--file-tree-width`).
 */
export function FileTreePane({ folder }: { folder: PanelFolder }) {
  const t = useMessages()
  const tree = folderTree(folder)
  const requestDelete = useFilesStore((state) => state.requestDelete)
  const [menu, setMenu] = useState<{ entry: string; selected: readonly string[] }>({
    entry: '',
    selected: [],
  })
  // A row's field opens once the menu has closed. It takes the keyboard
  // focus, as the dialog of Delete does, so the menu then leaves the focus
  // alone instead of giving it back to the tree.
  const afterMenu = useRef<(() => void) | null>(null)
  const focusTaken = useRef(false)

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
      className={`relative flex h-full w-(--file-tree-width) shrink-0 flex-col ${SETTLING_WIDTH_CLASS}`}
      data-testid="file-tree-pane"
    >
      {/* The panel's part of the window's top row, which drags the window. */}
      <div className="absolute inset-x-0 top-0 h-11.5 [app-region:drag]" />
      <FolderTitle folder={folder} />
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
          className="min-h-0 flex-1"
          onContextMenu={(event) => {
            // The field of a row that takes a name has no menu.
            if (inNameField(event.nativeEvent)) {
              event.preventBaseUIHandler()
              return
            }
            setMenu({ entry: entryAt(event.nativeEvent), selected: tree.model.getSelectedPaths() })
          }}
          onClick={(event) => {
            // A click that adds to the selection or makes a range of it opens nothing.
            if (event.metaKey || event.ctrlKey || event.shiftKey) return
            if (inNameField(event.nativeEvent)) return
            open(entryAt(event.nativeEvent), false)
          }}
          onDoubleClick={(event) => {
            if (!inNameField(event.nativeEvent)) open(entryAt(event.nativeEvent), true)
          }}
          onFocus={(event) => {
            const field = nameField(event.nativeEvent)
            if (field !== null) tree.emptyNewEntryField(field)
          }}
          // The keys are taken before the tree gets them: it would take ⌘↓
          // for ↓, and Return for closing the field that Return opens.
          onKeyDownCapture={(event) => {
            if (inNameField(event.nativeEvent)) return
            const shortcut = fileTreeShortcut(event.nativeEvent, api.primaryModifier)
            if (shortcut === null) return
            const focused = tree.model.getFocusedPath()
            if (shortcut === 'delete') {
              const selected = tree.model.getSelectedPaths()
              const entries = selected.length > 0 ? selected : focused === null ? [] : [focused]
              if (entries.length === 0) return
              requestDelete(folder, entries)
            } else {
              if (focused === null) return
              if (shortcut === 'open') open(focused, true)
              else tree.startRenaming(focused)
            }
            event.preventDefault()
            event.stopPropagation()
          }}
        >
          <FileTree
            model={tree.model}
            className="block size-full"
            style={TREE_STYLE}
            data-testid="file-tree"
          />
        </ContextMenuTrigger>
        <ContextMenuContent
          className="w-auto min-w-36"
          // Base UI asks once the menu has played its exit animation.
          finalFocus={() => !focusTaken.current}
        >
          <ContextMenuItem
            onClick={() =>
              openField(() => void tree.startCreating(newEntryParent(menu.entry), 'file'))
            }
            data-testid="file-tree-new-file"
          >
            <FilePlusIcon />
            {t.files.newFile}
          </ContextMenuItem>
          <ContextMenuItem
            onClick={() =>
              openField(() => void tree.startCreating(newEntryParent(menu.entry), 'folder'))
            }
            data-testid="file-tree-new-folder"
          >
            <FolderPlusIcon />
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
                <PencilIcon />
                {t.files.rename}
                <ContextMenuShortcut className="flex items-center">
                  {api.primaryModifier === 'meta' ? (
                    <CornerDownLeftIcon className="size-3.5" />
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
                <Trash2Icon />
                {t.files.delete}
                <ContextMenuShortcut className="flex items-center">
                  {api.primaryModifier === 'meta' ? (
                    <>
                      ⌘<DeleteIcon className="size-3.5" />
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
