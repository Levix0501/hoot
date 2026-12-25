import { useShallow } from 'zustand/react/shallow'
import { pageTab, shownFolder, useAppStore } from '../store/app-store'
import { useFilesStore } from '../store/files-store'
import { showChanges, useReview } from '../store/review-store'
import { CHAT_TABS } from '../store/session-order'
import { NoSession, WorkspacePage } from './session-area'
import { ChangesPanel } from './tasks/changes-panel'
import { WorkPanel } from './tasks/work-panel'

/**
 * The row of tabs of the current page, and the folder it is of; `null` for
 * the row of no folder.
 */
function useShownRow(): {
  strip: string
  projectRoot: string | null
  worktreePath: string | null
} | null {
  const shown = useAppStore(
    useShallow((state) => {
      const row = pageTab(state, state.currentPage)
      if (row === null) return null
      const file = state.currentPage?.kind === 'file'
      // A file's folder follows the open files, below.
      const folder = file ? null : shownFolder(state, useFilesStore.getState().folders)
      return {
        strip: row.strip,
        projectRoot: folder?.projectRoot ?? null,
        worktreePath: folder?.worktreePath ?? null,
        file,
      }
    }),
  )
  const folder = useFilesStore((state) =>
    shown?.file === true ? state.folders[shown.strip]?.folder : undefined,
  )
  if (shown === null) return null
  if (shown.strip === CHAT_TABS)
    return { strip: shown.strip, projectRoot: null, worktreePath: null }
  if (shown.file) {
    return folder === undefined
      ? null
      : { strip: shown.strip, projectRoot: folder.projectRoot, worktreePath: folder.worktreePath }
  }
  if (shown.projectRoot === null) return null
  return { strip: shown.strip, projectRoot: shown.projectRoot, worktreePath: shown.worktreePath }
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
