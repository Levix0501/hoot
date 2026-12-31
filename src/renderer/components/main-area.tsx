import { ComputerTerminal01Icon, FolderPlusIcon } from '@hugeicons/core-free-icons'
import { useEffect, useState, type ComponentType } from 'react'
import { CHATS_FOLDER } from '../../shared/files'
import { useMessages } from '../lib/messages'
import { cn } from '../lib/utils'
import { useAppStore } from '../store/app-store'
import { useFilesStore } from '../store/files-store'
import { isProjectPage, type ProjectPage, type ProjectPageKind } from '../store/page-history'
import { useFloatingTreeEnds } from './files/pane-file-tree'
import { Icon } from './icon'
import { LeftSide } from './left-side'
import { CARD_CLASS, MainFrame } from './main-card'
import { RightSide } from './right-side'
import { ScheduledPage } from './scheduled/scheduled-page'
import { TasksPage } from './tasks/tasks-page'
import { Button } from './ui/button'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from './ui/empty'
import { useMainRow, useShownRow, useTreePlace, type MainRow } from './use-main-row'

/**
 * The two sides of a row of tabs: for a folder, the session of an agent there
 * on the left (see `LeftSide`), and on the right the row's panes, one of them
 * with the folder's file tree (see `RightSide`), as many of the two as there
 * are columns for (see `shownSides`); for no folder, its panes alone. In full
 * view, the tabs on the right stay above the left side, in a row of their own
 * where the window's top row has no room for them. While the edge between the
 * two sides is held, the left one stays also where that is dragged past it, out
 * of sight, so that it is there at once on the way back. The files open in the
 * row on screen are looked at again as the window gets the focus, and followed
 * on disk, also those of a folder on another computer, which that computer
 * follows.
 */
function RowSidesPage({ strip, folder }: MainRow) {
  const { layout, shown } = useShownRow({ strip, folder })
  // As the right side slides out, the tree stays in it.
  const tree = useTreePlace(folder, layout, { ...shown, right: true })
  useFloatingTreeEnds(shown.right && tree?.docked === false)
  // While the edge between the two sides is held, how wide the left one was before.
  const [held, setHeld] = useState<number | null>(null)
  const showFolder = useFilesStore((state) => state.showFolder)

  useEffect(() => {
    showFolder(folder ?? CHATS_FOLDER)
    return () => showFolder(null)
  }, [folder, showFolder])

  return (
    <div
      className={cn(
        'relative flex min-h-0 min-w-0 flex-1',
        shown.full && shown.left && 'flex-col-reverse',
      )}
    >
      {folder !== null && (shown.left || held !== null) && (
        <LeftSide folder={folder} hiddenWidth={shown.left ? null : held} />
      )}
      <RightSide
        strip={strip}
        folder={folder}
        layout={layout}
        shown={shown}
        tree={tree}
        held={held !== null}
        onHeld={setHeld}
      />
    </div>
  )
}

/** The pages of a project's own, by the project's root. */
const PROJECT_PAGES: Record<ProjectPageKind, ComponentType<{ root: string }>> = {
  tasks: TasksPage,
  scheduled: ScheduledPage,
}

/** The card of a project's own page, which has all the room of the main area. */
function ProjectPageCard({ page }: { page: ProjectPage }) {
  const Page = PROJECT_PAGES[page.kind]
  return (
    <div
      className={cn(CARD_CLASS, 'flex min-h-0 flex-1 flex-col')}
      data-card=""
      data-project-page=""
      data-testid="project-page"
      data-page={page.kind}
    >
      <Page root={page.projectRoot} />
    </div>
  )
}

/**
 * The card shown while there is no project to start a session in; blank until
 * the window has opened on a page.
 */
function NoSession() {
  const t = useMessages()
  const opened = useAppStore((state) => state.opened)
  const addProject = useAppStore((state) => state.addProject)
  return (
    <div className={cn(CARD_CLASS, 'flex flex-1 flex-col')} data-card="">
      {opened && (
        <Empty className="flex-1" data-testid="no-session">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Icon icon={ComputerTerminal01Icon} />
            </EmptyMedia>
            <EmptyTitle>{t.sessions.none}</EmptyTitle>
            <EmptyDescription>{t.sessions.addProjectFirst}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button onClick={() => void addProject()}>
              <Icon icon={FolderPlusIcon} />
              {t.projects.add}
            </Button>
          </EmptyContent>
        </Empty>
      )}
    </div>
  )
}

/**
 * The main area: the row of tabs the current page is in, on its two sides, or
 * a project's own page, or a card without a page.
 */
export function MainArea() {
  const page = useAppStore(({ currentPage }) =>
    currentPage !== null && isProjectPage(currentPage) ? currentPage : null,
  )
  const row = useMainRow()

  return (
    <MainFrame>
      {page !== null ? (
        <ProjectPageCard key={page.projectRoot} page={page} />
      ) : row === null ? (
        <NoSession />
      ) : (
        <RowSidesPage key={row.strip} {...row} />
      )}
    </MainFrame>
  )
}
