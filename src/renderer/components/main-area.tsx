import { useShallow } from 'zustand/react/shallow'
import { pageTab, shownFolder, useAppStore } from '../store/app-store'
import { useFilesStore } from '../store/files-store'
import { CHAT_TABS } from '../store/session-order'
import { AllWorkPage } from './all-work/all-work-page'
import { IssueListPage } from './issues/issue-list-page'
import { IssuePage } from './issues/issue-page'
import { RoutinesPage } from './routines/routines-page'
import { NoSession, WorkspacePage } from './session-area'

/**
 * The row of tabs of the current page, for a session's page, a file's or an
 * open issue's, and the folder it is of: the session's, or for a chat or an
 * issue open in a folder's row, that folder; or the file's.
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

/**
 * What the main area shows: the current page, or the empty page without one.
 * A session's page, a file's and an open issue's show the panes of their row
 * of tabs. The settings are shown in place of the main area, not in it.
 */
export function MainArea() {
  const page = useAppStore((state) => state.currentPage)
  const row = useShownRow()
  switch (page?.kind) {
    case 'session':
    case 'file':
    case 'issue-tab':
      return row === null ? <NoSession /> : <WorkspacePage key={row.strip} {...row} />
    case 'issue-list':
      return <IssueListPage />
    case 'issue':
      return <IssuePage key={`issue-${page.issueId}`} issueId={page.issueId} />
    case 'all-work':
      return <AllWorkPage />
    case 'routines':
      return <RoutinesPage />
    case 'settings':
      return null
    case undefined:
      return <NoSession />
  }
}
