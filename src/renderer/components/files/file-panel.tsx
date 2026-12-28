import { SidebarRightIcon } from '@hugeicons/core-free-icons'
import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type Ref,
  type RefObject,
} from 'react'
import { trashName } from '../../../shared/file-manager'
import { FILE_TREE_WIDTH, draggedPanelEdge } from '../../../shared/file-panel'
import { entryName, folderKey, isFolderPath, type PanelFolder } from '../../../shared/files'
import { messages } from '../../../shared/i18n/messages'
import { api } from '../../lib/api'
import { rich, useMessages } from '../../lib/messages'
import { focusBeforeOverlays } from '../../lib/overlay-focus'
import { filePanelSlideEnded } from '../../lib/sidebar-slide'
import { trashNameOf, useFilesStore, type Deletion } from '../../store/files-store'
import { Icon } from '../icon'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog'
import { Button } from '../ui/button'
import { TooltipProvider } from '../ui/tooltip'
import { BUTTON_CLASS, NavigationButton } from '../navigation-button'
import { FileTreePane, SETTLING_WIDTH_CLASS } from './file-tree-pane'

/**
 * Follows the pointer that pressed the panel's left edge until it is let go
 * of. The width `dragged` gives the panel, for the pointer at `x` having
 * pressed the edge at `startX` in a page `pageWidth` wide, is set on the
 * page directly, so the panel follows the pointer without being rendered
 * again, and saved when the pointer is let go of. Where `dragged` gives
 * none, the panel slides out, as when it is toggled, and keeps the width it
 * had before; brought back, it slides in, then follows the pointer again.
 * The edge is held for as long as the pointer is down: its line shows, the
 * resize cursor shows wherever the pointer is, nothing is selected, and the
 * terminals keep their size until the edge is let go of. A width still
 * sliding to its default (see {@link slideToWidths}) follows the pointer at
 * once.
 */
function dragEdge(
  down: ReactPointerEvent<HTMLElement>,
  dragged: (startX: number, x: number, pageWidth: number) => number | null,
): void {
  const handle = down.currentTarget
  // The page, whose style holds the panel's width, and which stays while the panel hides.
  const page = handle.closest<HTMLElement>('[data-session-page]')
  if (!page) return
  delete page.dataset.filePanelSettling
  const { pointerId, clientX: startX } = down
  // The pointer's events keep coming to the edge wherever the pointer goes.
  handle.setPointerCapture(pointerId)
  const pageWidth = page.getBoundingClientRect().width
  const store = useFilesStore.getState
  const show = (width: number) => page.style.setProperty('--file-tree-width', `${width}px`)

  // The width the pointer gives the panel, from when it first moves.
  let width: number | null = null
  // Whether the pointer has hidden the panel.
  let hidden = false

  const onMove = (event: PointerEvent) => {
    if (event.pointerId !== pointerId) return
    const next = dragged(startX, event.clientX, pageWidth)
    if (next === null) {
      if (hidden) return
      hidden = true
      // The edge goes with the panel; the page, which stays, gets the pointer's events.
      page.setPointerCapture(pointerId)
      store().setPanelOpen(false)
      return
    }
    width = next
    show(next)
    if (hidden) {
      hidden = false
      store().setPanelOpen(true)
    }
  }

  const onUp = (event: PointerEvent) => {
    if (event.pointerId !== pointerId) return
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onUp)
    // Hidden, the panel shows with the width it had when it comes back.
    if (hidden) show(store().layout.treeWidth)
    else if (width !== null) store().setTreeWidth(width)
    delete document.documentElement.dataset.filePanelResizing
    store().setResizing(false)
  }

  // Shows the edge's line while it is held.
  document.documentElement.dataset.filePanelResizing = ''
  store().setResizing(true)
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onUp)
}

/** How often the panel was given a width without the pointer: only the last ends the slide. */
let settlings = 0

/**
 * Gives the panel the width `change` sets, without the pointer, as when a
 * double click on `edge` gives it its default width back: it slides to it as
 * the sidebar slides to its default width, in 200 ms at an even pace, while
 * the terminal keeps its size until it is in place.
 */
function slideToWidths(edge: HTMLElement, change: () => void): void {
  const page = edge.closest<HTMLElement>('[data-session-page]')
  if (!page) return change()
  const settling = ++settlings
  page.dataset.filePanelSettling = ''
  change()
  // Once the page has the new width, which React gives it, and it is in place.
  requestAnimationFrame(() => {
    void filePanelSlideEnded().then(() => {
      if (settling === settlings) delete page.dataset.filePanelSettling
    })
  })
}

/** Follows the pointer that pressed the panel's left edge, resizing the panel (see {@link dragEdge}). */
function dragPanelEdge(down: ReactPointerEvent<HTMLElement>): void {
  const start = useFilesStore.getState().layout.treeWidth
  dragEdge(down, (startX, x, pageWidth) => draggedPanelEdge(start, startX, x, pageWidth))
}

/**
 * The panel's left edge, below the window's top row: dragging it resizes the
 * panel (see {@link dragEdge}), and a double click gives it its default width
 * back, sliding to it (see {@link slideToWidths}). It reaches 8 pixels either
 * side of the line it sits on, which a line covers while the pointer is on
 * it or the edge is held, as on the sidebar's edge.
 */
function ResizeEdge({
  onPointerDown,
}: {
  onPointerDown(event: ReactPointerEvent<HTMLElement>): void
}) {
  const t = useMessages()
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t.files.resizePanel}
      className="group/resize absolute top-11.5 bottom-0 -left-2 z-10 w-4 cursor-col-resize touch-none select-none"
      onPointerDown={(event) => {
        if (event.button === 0) onPointerDown(event)
      }}
      onMouseDown={(event) => event.preventDefault()}
      onDoubleClick={(event) =>
        slideToWidths(event.currentTarget, () =>
          useFilesStore.getState().setTreeWidth(FILE_TREE_WIDTH.default),
        )
      }
      data-testid="file-panel-resize"
    >
      <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-linear-to-b from-transparent via-foreground/25 to-transparent opacity-0 group-hover/resize:opacity-100 in-data-[file-panel-resizing]:opacity-100" />
    </div>
  )
}

/** How long the panel takes to slide in or out, at an even pace: as long as the sidebar takes. */
const SLIDE_DURATION = 200

/** What a slide out leaves on the panel to keep it out of sight until it leaves the page. */
const SLID_OUT_STYLES = ['margin-right', 'min-width', 'max-width', 'flex-shrink']

/**
 * Slides the panel in from the window's right edge when `open` turns true,
 * and back out when it turns false, as the sidebar slides at the left edge:
 * the panel keeps the width it shows while its margin takes it in or out,
 * and the terminal narrows or widens beside it. A slide turned back half
 * way goes back from where it is. The panel shows, still or sliding, while
 * `shown` is true, which lasts until it has slid out; on a page that first
 * shows it, it is in place at once.
 */
function usePanelSlide(open: boolean): { shown: boolean; ref: RefObject<HTMLDivElement | null> } {
  const ref = useRef<HTMLDivElement>(null)
  const [shown, setShown] = useState(open)
  if (open && !shown) setShown(true)
  // Whether the panel was open, so that only a change slides it.
  const wasOpen = useRef(open)

  useLayoutEffect(() => {
    if (wasOpen.current === open) return
    wasOpen.current = open
    const panel = ref.current
    if (!panel) return
    const sliding = panel.getAnimations()
    const width = panel.getBoundingClientRect().width
    // Where the panel is: in place, or as far as the slide it turns back took it.
    const from =
      sliding.length > 0
        ? Number.parseFloat(getComputedStyle(panel).marginRight)
        : open
          ? -width
          : 0
    const to = open ? 0 : -width
    for (const animation of sliding) animation.cancel()
    for (const property of SLID_OUT_STYLES) panel.style.removeProperty(property)
    // The width it shows, also in a page too narrow for all of it, until it
    // is in place; its own width, which React sets, stays as it is.
    const fixed = { minWidth: `${width}px`, maxWidth: `${width}px`, flexShrink: '0' }
    // At once when it has no width to slide by, as on a page not laid out.
    const slide = panel.animate(
      [
        { ...fixed, marginRight: `${from}px` },
        { ...fixed, marginRight: `${to}px` },
      ],
      {
        duration: width === 0 ? 0 : (SLIDE_DURATION * Math.abs(to - from)) / width,
        easing: 'linear',
      },
    )
    slide.onfinish = () => {
      if (open) return
      // Out of sight until it leaves the page, not back in place for a frame.
      Object.assign(panel.style, { ...fixed, marginRight: `${to}px` })
      setShown(false)
    }
  }, [open])

  return { shown, ref }
}

/**
 * The file panel of a folder, right of its panes, while `open` says it
 * shows: it slides in from the window's right edge as it shows and back out
 * as it hides, as the sidebar does at the left edge (see
 * {@link usePanelSlide}).
 */
export function FilePanel({ open, ...folder }: PanelFolder & { open: boolean }) {
  const { shown, ref } = usePanelSlide(open)
  return shown ? <FilePanelContent ref={ref} {...folder} /> : null
}

/**
 * The panel itself: the folder's tree at the window's right edge. Dragging
 * its left edge resizes it, and past half its narrowest width hides it, as
 * the sidebar's edge does the sidebar. It narrows to leave the panes room
 * beside it.
 */
function FilePanelContent({
  projectRoot,
  worktreePath,
  ref,
}: PanelFolder & { ref: Ref<HTMLDivElement> }) {
  const folder = useMemo(() => ({ projectRoot, worktreePath }), [projectRoot, worktreePath])
  return (
    // Opaque, as the page under it is: the terminals, which keep their size
    // while the panel slides or its edge is dragged, do not show through.
    <div
      ref={ref}
      className={`relative flex h-full min-w-0 shrink border-l short-line bg-background [--file-tree-width:inherit] ${SETTLING_WIDTH_CLASS}`}
      // Its width, which the page holds (see index.css), and the line at its left edge.
      style={{ width: 'calc(var(--file-tree-width) + 1px)' }}
      data-file-panel=""
      data-testid="file-panel"
    >
      <ResizeEdge onPointerDown={dragPanelEdge} />
      <FileTreePane key={folderKey(folder)} folder={folder} />
    </div>
  )
}

/**
 * The button at the window's top right that shows and hides the file panel,
 * with ⌘⇧E as its shortcut; it stays in place either way. Its tooltip shows
 * as the navigation's do, and pressing it leaves the keyboard focus where it is.
 */
export function FilePanelToggle() {
  const t = useMessages()
  const open = useFilesStore((state) => state.layout.open)
  const togglePanel = useFilesStore((state) => state.togglePanel)
  return (
    <div className="absolute top-0 right-[calc(var(--window-controls-width)+--spacing(2))] z-20 flex h-11.5 items-center [app-region:no-drag]">
      <TooltipProvider delay={700} timeout={300}>
        <NavigationButton label={t.files.togglePanel} shortcut="⌘⇧E">
          <Button
            variant="ghost"
            size="icon-sm"
            className={BUTTON_CLASS}
            onClick={togglePanel}
            aria-label={t.files.togglePanel}
            aria-pressed={open}
            data-testid="toggle-file-panel"
          >
            <Icon icon={SidebarRightIcon} />
          </Button>
        </NavigationButton>
      </TooltipProvider>
    </div>
  )
}

/** What the dialog asks of a deletion: its title, and what goes to the Trash. */
function deletionQuestion(deletion: Deletion): { title: string; what: string | null } {
  const [only] = deletion.entries
  if (deletion.entries.length > 1 || only === undefined) {
    return { title: messages().files.deleteItemsTitle(deletion.entries.length), what: null }
  }
  return {
    title: isFolderPath(only)
      ? messages().files.deleteFolderTitle
      : messages().files.deleteFileTitle,
    what: only,
  }
}

/**
 * Asks before entries of a file panel's folder go to the Trash (the Recycle
 * Bin on Windows, of the computer the folder is on), with what is in them,
 * as their menu's Delete or ⌘⌫ in the tree asks for.
 */
export function DeleteEntriesDialog() {
  const t = useMessages()
  const deleting = useFilesStore((state) => state.deleting)
  const answerDelete = useFilesStore((state) => state.answerDelete)
  // Kept while the dialog fades out after the answer.
  const [shown, setShown] = useState<Deletion | null>(null)
  if (deleting !== null && deleting !== shown) setShown(deleting)
  const question = shown === null ? null : deletionQuestion(shown)
  const trash = shown === null ? trashName(api.platform) : trashNameOf(shown.folder)
  return (
    <AlertDialog
      open={deleting !== null}
      onOpenChange={(open) => {
        if (!open) answerDelete(false)
      }}
    >
      <AlertDialogContent finalFocus={focusBeforeOverlays} data-testid="delete-entries-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle>{question?.title}</AlertDialogTitle>
          <AlertDialogDescription>
            {question?.what != null
              ? rich(
                  (isFolderPath(question.what) ? t.files.trashFolderBody : t.files.trashFileBody)(
                    <span className="font-medium text-foreground [overflow-wrap:anywhere]">
                      {entryName(question.what)}
                    </span>,
                    trash,
                  ),
                )
              : t.files.trashItemsBody(trash)}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel data-testid="delete-entries-cancel">
            {t.common.cancel}
          </AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => answerDelete(true)}
            data-testid="delete-entries-confirm"
          >
            {t.files.moveTo(trash)}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
