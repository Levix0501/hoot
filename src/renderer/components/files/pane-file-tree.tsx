import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { draggedTreeWidth, FILE_TREE_WIDTH } from '../../../shared/file-panel'
import { folderKey, type PanelFolder } from '../../../shared/files'
import { changeWidth, slide, stopSliding } from '../../lib/card-slide'
import { useMessages } from '../../lib/messages'
import { cn } from '../../lib/utils'
import { useAppStore } from '../../store/app-store'
import { useFilesStore } from '../../store/files-store'
import { keepRightWidth } from '../../store/right-side-store'
import { FILE_MIN_WIDTH } from '../../store/row-sides'
import { FLOATING_CLASS } from '../frame-sidebar'
import { ResizeHandle, type Hold } from '../resize-handle'
import { FileTreePane } from './file-tree-pane'

/** How the file tree is in a pane: next to the pane's file, or out over it. */
export type TreeForm = 'docked' | 'floating'

/**
 * How wide the tree is in the pane's body, in CSS: as it was resized, or as
 * much as its file leaves it; out over the file, it leaves some of that in
 * sight.
 */
const WIDTHS: Record<TreeForm, (width: number) => string> = {
  docked: (width) => `min(${width}px, max(${FILE_TREE_WIDTH.min}px, 100cqw - ${FILE_MIN_WIDTH}px))`,
  floating: (width) => `min(${width}px, 100cqw - 48px)`,
}

/**
 * The file tree of the folder at the right of a pane that shows a file, as
 * tall as the pane (see `treePlace`). It slides in from the pane's right edge
 * as it is opened, or comes to the pane from another one, and back out as it
 * is closed, while the file makes room for it or takes it again; where it is
 * out over the file, a file picked in it or a press beside it puts it away. As
 * the pane goes from a file to another kind of tab and back, it goes and comes
 * with the file. Its left edge resizes it.
 */
export function PaneFileTree({
  folder: { projectRoot, worktreePath },
  form,
  file,
  elsewhere,
}: {
  folder: PanelFolder
  /** `null` while it is not in the pane. */
  form: TreeForm | null
  /** Whether the pane shows a file. */
  file: boolean
  /** Whether it is in another pane. */
  elsewhere: boolean
}) {
  const t = useMessages()
  const folder = useMemo(() => ({ projectRoot, worktreePath }), [projectRoot, worktreePath])
  const treeWidth = useFilesStore((state) => state.layout.treeWidth)
  const card = useRef<HTMLDivElement>(null)

  // As it is drawn: closed while the pane shows a file, as it was until it has slid out.
  const [{ last, drawn }, setView] = useState({ last: { form, file }, drawn: form })
  if (last.form !== form || last.file !== file) {
    const leaves = form === null && !elsewhere && file && last.file
    setView({ last: { form, file }, drawn: leaves ? drawn : form })
  }
  const shown = form !== null
  const before = useRef({ shown, file })
  useLayoutEffect(() => {
    const was = before.current
    before.current = { shown, file }
    if (was.shown === shown) return
    if (!file || !was.file) stopSliding(card.current)
    else slide(card.current, shown, () => setView((view) => ({ ...view, drawn: null })))
  }, [shown, file])

  if (drawn === null) return null

  /**
   * Takes hold of its left edge, which it follows, as does the file beside it.
   * Dragged past half its narrowest width, it hides, as the sidebar does, and
   * is back as wide as it was.
   */
  const hold = (): Hold | null => {
    const start = card.current?.getBoundingClientRect().width ?? 0
    const room = card.current?.parentElement?.getBoundingClientRect().width ?? 0
    if (start === 0 || room === 0) return null
    const files = useFilesStore.getState()
    let width: number | null = null
    let hidden = false
    const show = (next: string) => {
      if (card.current !== null) card.current.style.width = next
    }
    return {
      move(delta) {
        keepRightWidth()
        // As far as it goes, with the End key, it stays in sight.
        const next =
          delta === Infinity
            ? FILE_TREE_WIDTH.min
            : draggedTreeWidth(start - delta, room - FILE_MIN_WIDTH)
        if (next === null) {
          if (hidden) return
          hidden = true
          show(WIDTHS.docked(treeWidth))
          files.setPanelOpen(false)
          return
        }
        if (hidden) {
          hidden = false
          flushSync(() => files.setPanelOpen(true))
        }
        width = next
        show(`${next}px`)
      },
      end() {
        if (hidden || width === null) return
        show(WIDTHS.docked(width))
        files.setTreeWidth(width)
      },
    }
  }

  const reset = () => {
    const from = card.current?.getBoundingClientRect().width ?? 0
    keepRightWidth()
    flushSync(() => useFilesStore.getState().setTreeWidth(FILE_TREE_WIDTH.default))
    changeWidth(card.current, from)
  }

  return (
    <div
      ref={card}
      className={cn(
        'flex h-full shrink-0 border-l bg-background',
        drawn === 'floating' ? ['absolute inset-y-0 right-0 z-40', FLOATING_CLASS] : 'relative',
      )}
      style={{ width: WIDTHS[drawn](treeWidth) }}
      data-file-tree={drawn}
      data-testid="file-panel"
    >
      {drawn === 'docked' && (
        <ResizeHandle
          axis="row"
          line
          label={t.files.resizePanel}
          value={
            (100 * (FILE_TREE_WIDTH.max - treeWidth)) / (FILE_TREE_WIDTH.max - FILE_TREE_WIDTH.min)
          }
          hold={hold}
          reset={reset}
          testId="file-panel-resize"
        />
      )}
      <FileTreePane key={folderKey(folder)} folder={folder} />
    </div>
  )
}

/** Has the file tree out over a file no longer be asked for once it is not there: next to it, or with no file shown. */
export function useFloatingTreeEnds(floats: boolean): void {
  const asked = useAppStore((state) => state.floating === 'files')
  const closeFloating = useAppStore((state) => state.closeFloating)
  useEffect(() => {
    if (asked && !floats) closeFloating()
  }, [asked, floats, closeFloating])
}
