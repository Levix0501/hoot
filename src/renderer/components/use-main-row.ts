import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type { PanelFolder } from '../../shared/files'
import { shownRow, useAppStore } from '../store/app-store'
import { useFilesStore } from '../store/files-store'
import type { PaneLayout } from '../store/pane-layout'
import { shownSides, type ShownSides } from '../store/row-sides'
import { useShownLayout } from './workspace'

/** The row of tabs the main area shows, by its key, and its folder, which is `null` for the row of no folder. */
export interface MainRow {
  strip: string
  folder: PanelFolder | null
}

/** What of a row is on screen: its left side, its right one, and what is in that. */
export interface ShownRow extends ShownSides {
  panes: boolean
  tree: boolean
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

/** What of a row is on screen while the main area shows it, and the layout of its panes. */
export function useShownRow({ strip, folder }: MainRow): {
  layout: PaneLayout | null
  shown: ShownRow
} {
  const layout = useShownLayout(strip)
  const treeOpen = useFilesStore((state) => state.layout.open)
  const kept = useAppStore((state) => state.rowSides[strip])
  const fits = useAppStore((state) => state.rightFits)
  const panes = layout !== null
  const tree = folder !== null && treeOpen
  const zoomed = layout !== null && layout.zoomed !== null
  const sides = shownSides(kept, { folder: folder !== null, panes, tree, zoomed }, fits)
  return { layout, shown: { ...sides, panes, tree } }
}
