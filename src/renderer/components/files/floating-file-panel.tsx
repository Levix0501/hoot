import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { PanelFolder } from '../../../shared/files'
import { useAppStore } from '../../store/app-store'
import { useFilesStore } from '../../store/files-store'
import { FLOATING_CLASS } from '../frame-sidebar'
import { slide } from '../right-side'
import { FilePanel, FilePanelToggle } from './file-panel'

/**
 * The file tree of the folder shown where the window has no column for it: a
 * card over the main area's right end, which slides in from the window's edge
 * when it is asked for, and out again once a file was picked in it. In its
 * column again (`docked`), it is not here.
 */
export function FloatingFilePanel({ folder, docked }: { folder: PanelFolder; docked: boolean }) {
  const shown = useAppStore((state) => state.floating === 'files') && !docked
  const closeFloating = useAppStore((state) => state.closeFloating)
  const treeWidth = useFilesStore((state) => state.layout.treeWidth)
  const card = useRef<HTMLDivElement>(null)
  // Until it has slid out.
  const [drawn, setDrawn] = useState(shown)
  if (drawn !== shown && (shown || docked)) setDrawn(shown)

  useLayoutEffect(() => slide(card.current, shown, () => setDrawn(false)), [shown])
  // It got its column without the window changing, as once the last tab beside it closed.
  useEffect(() => {
    if (docked) closeFloating()
  }, [docked, closeFloating])

  if (!drawn) return null
  return (
    <div
      ref={card}
      className="absolute inset-y-0 right-0 z-40 flex"
      data-floating-files=""
      data-testid="floating-files"
    >
      <FilePanel
        folder={folder}
        width={`min(${treeWidth}px, 100cqw - 48px)`}
        className={FLOATING_CLASS}
      />
      <div className="absolute top-0 right-3 z-20 flex h-13 items-center [app-region:no-drag]">
        <FilePanelToggle shown />
      </div>
    </div>
  )
}
