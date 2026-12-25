import { useShallow } from 'zustand/react/shallow'
import { pageFolder, pageTab, useAppStore } from '../store/app-store'
import { CHAT_TABS } from '../store/session-order'
import { NoSession, WorkspacePage } from './session-area'

/**
 * The row of tabs of the current page, and the folder the page is of, which
 * is `null` in the row of no folder; `null` without a row.
 */
function useShownRow(): {
  strip: string
  projectRoot: string | null
  worktreePath: string | null
} | null {
  return useAppStore(
    useShallow((state) => {
      const strip = pageTab(state, state.currentPage)?.strip
      const folder = pageFolder(state, state.currentPage)
      if (strip === undefined || (folder === null && strip !== CHAT_TABS)) return null
      return {
        strip,
        projectRoot: folder?.projectRoot ?? null,
        worktreePath: folder?.worktreePath ?? null,
      }
    }),
  )
}

/**
 * What the main area shows: the panes of the current page's row of tabs, or
 * the empty page without a page. The settings are shown in place of the main
 * area, not in it.
 */
export function MainArea() {
  const row = useShownRow()
  return row === null ? <NoSession /> : <WorkspacePage key={row.strip} {...row} />
}
