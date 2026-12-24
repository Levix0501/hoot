import { useShallow } from 'zustand/react/shallow'
import { pageTab, shownFolder, useAppStore } from '../store/app-store'
import { useFilesStore } from '../store/files-store'
import { showChanges, useReview } from '../store/review-store'
import { CHAT_TABS } from '../store/session-order'
import { ProjectPage } from './project-page'
import { RoutinesPage } from './routines/routines-page'
import { NoSession, WorkspacePage } from './session-area'
import { ChangesPanel } from './tasks/changes-panel'
import { TasksPage } from './tasks/tasks-page'

/**
 * The row of tabs of the current page, for a session's page, a file's or a
 * web page's, and the folder it is of: the session's, or for a chat open in
 * a folder's row, that folder; the file's; or the web page's row's.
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

/** The current page (see `MainArea`). */
function ShownPage() {
  const page = useAppStore((state) => state.currentPage)
  const row = useShownRow()
  switch (page?.kind) {
    case 'session':
    case 'file':
    case 'browser':
      return row === null ? <NoSession /> : <WorkspacePage key={row.strip} {...row} />
    case 'project':
      // Keyed as the row of the project's own folder, whose first tab takes
      // the page's place beside the same file panel.
      return (
        <WorkspacePage
          key={page.root}
          strip={page.root}
          projectRoot={page.root}
          worktreePath={null}
        >
          <ProjectPage root={page.root} />
        </WorkspacePage>
      )
    case 'tasks':
      return <TasksPage />
    case 'routines':
      return <RoutinesPage />
    case 'settings':
      return null
    case undefined:
      return <NoSession />
  }
}

const closeChanges = () => showChanges(null)

/**
 * What the main area shows: the current page, or the empty page without one.
 * A session's page, a file's and a web page's show the panes of their row
 * of tabs, and a project's own page what can start in the project. Over the
 * page, the changes of an issue its Review opened, on the Tasks page or in
 * the sidebar (see `ChangesPanel`). The settings are shown in place of the
 * main area, not in it.
 */
export function MainArea() {
  const review = useReview((state) => state.issueId)
  return (
    <>
      <ShownPage />
      {review !== null && <ChangesPanel key={review} issueId={review} onClose={closeChanges} />}
    </>
  )
}
