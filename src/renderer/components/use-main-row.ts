import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type { PanelFolder } from '../../shared/files'
import { mainColumns, rightSideOf, shownRow, useAppStore } from '../store/app-store'
import { useFilesStore } from '../store/files-store'
import type { PaneLayout } from '../store/pane-layout'
import { useRightSideStore } from '../store/right-side-store'
import { shownSides, treePlace, type ShownSides, type TreePlace } from '../store/row-sides'
import { useShownLayout } from './workspace'

/** The row of tabs the main area shows, by its key, and its folder, which is `null` for the row of no folder. */
export interface MainRow {
  strip: string
  folder: PanelFolder | null
}

/** The row the main area shows; `null` while it shows none. */
export function useMainRow(): MainRow | null {
  const row = useAppStore(
    useShallow((state) => {
      const shown = shownRow(state)
      if (shown === null) return null
      const { strip, folder } = shown
      return {
        strip,
        projectRoot: folder?.projectRoot ?? null,
        worktreePath: folder?.worktreePath ?? null,
      }
    }),
  )
  return useMemo(() => {
    if (row === null) return null
    const { strip, projectRoot, worktreePath } = row
    return { strip, folder: projectRoot === null ? null : { projectRoot, worktreePath } }
  }, [row])
}

/** Which of a row's sides are on screen while the main area shows it, and the layout of its panes. */
export function useShownRow({ strip, folder }: MainRow): {
  layout: PaneLayout | null
  shown: ShownSides
} {
  const layout = useShownLayout(strip)
  const kept = useAppStore((state) => state.rowSides[strip])
  const columns = useAppStore(mainColumns)
  const row = { folder: folder !== null, ...rightSideOf(layout) }
  return { layout, shown: shownSides(kept, row, columns) }
}

/** Where the file tree of a row is on screen, with the row's sides as `shown` says (see `treePlace`). */
export function useTreePlace(
  folder: PanelFolder | null,
  layout: PaneLayout | null,
  shown: ShownSides,
): TreePlace | null {
  const open = useFilesStore((state) => state.layout.open)
  const floating = useAppStore((state) => state.floating === 'files')
  return useRightSideStore(
    useShallow(({ mainWidth, room }) =>
      folder === null
        ? null
        : treePlace(layout, shown, { open, floating }, { main: mainWidth, panes: room.width }),
    ),
  )
}

/** Whether the file tree is on screen. */
export function useFileTreeShown(): boolean {
  const row = useMainRow() ?? { strip: '', folder: null }
  const { layout, shown } = useShownRow(row)
  return useTreePlace(row.folder, layout, shown) !== null
}
