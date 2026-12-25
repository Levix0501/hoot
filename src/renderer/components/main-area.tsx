import { useShallow } from 'zustand/react/shallow'
import { pageFolder, pageTab, useAppStore } from '../store/app-store'
import { showChanges, useReview } from '../store/review-store'
import { CHAT_TABS } from '../store/session-order'
import { NoSession, WorkspacePage } from './session-area'
import { ChangesPanel } from './tasks/changes-panel'
import { WorkPanel } from './tasks/work-panel'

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

/** The panes of the current page's row of tabs, or the empty page without a page. */
function ShownPage() {
  const row = useShownRow()
  return row === null ? <NoSession /> : <WorkspacePage key={row.strip} {...row} />
}

const closeIssue = () => useAppStore.getState().setWorkPanelIssue(null)
const closeChanges = () => showChanges(null)

/**
 * What the main area shows: the current page, or the empty page without one.
 * Over the page, the panel of an issue opened on the Tasks page (see
 * `WorkPanel`), or the changes of one its Review opened, there or in the
 * sidebar (see `ChangesPanel`). The settings are shown in place of the main
 * area, not in it.
 */
export function MainArea() {
  const issue = useAppStore((state) => state.workPanelIssueId)
  const review = useReview((state) => state.issueId)
  return (
    <>
      <ShownPage />
      {issue !== null && <WorkPanel key={issue} issueId={issue} onClose={closeIssue} />}
      {review !== null && <ChangesPanel key={review} issueId={review} onClose={closeChanges} />}
    </>
  )
}
