import { FolderPlusIcon, SquareTerminalIcon } from 'lucide-react'
import { useEffect, useMemo } from 'react'
import { TERMINAL_MIN_WIDTH } from '../../shared/file-panel'
import { CHATS_FOLDER } from '../../shared/files'
import { useMessages } from '../lib/messages'
import { useAppStore } from '../store/app-store'
import { useFilesStore } from '../store/files-store'
import { useRemoteStore } from '../store/remote-store'
import { FilePanel, FilePanelToggle } from './files/file-panel'
import { Button } from './ui/button'
import { Workspace } from './workspace'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from './ui/empty'

/**
 * The page of a row of tabs, which a session's page or a file's shows: the
 * row's panes (see `Workspace`), and for a folder, also its file panel,
 * right of them while it is shown, and the button that shows and hides it,
 * at the top row's right end. The files open in the row on screen are looked
 * at again as the window gets the focus, and followed on disk, also those
 * of a folder on another computer, which that computer follows.
 */
export function WorkspacePage({
  strip,
  projectRoot,
  worktreePath,
}: {
  strip: string
  /** The folder of the row; `null` for the chats', which runs in folders of their own. */
  projectRoot: string | null
  worktreePath: string | null
}) {
  const filePanelOpen = useFilesStore((state) => state.layout.open)
  const treeWidth = useFilesStore((state) => state.layout.treeWidth)
  const showFolder = useFilesStore((state) => state.showFolder)
  const folder = useMemo(
    () => (projectRoot === null ? null : { projectRoot, worktreePath }),
    [projectRoot, worktreePath],
  )

  useEffect(() => {
    showFolder(folder ?? CHATS_FOLDER)
    return () => showFolder(null)
  }, [folder, showFolder])

  return (
    <div
      className="relative flex min-h-0 flex-1"
      // The width of the file panel, which dragging its edge sets here
      // directly while the panel follows the pointer.
      style={{ '--file-tree-width': `${treeWidth}px` } as React.CSSProperties}
      data-session-page=""
    >
      {/* Narrowed by the file panel no further than this, or half the page in a narrow window. */}
      <div
        className="flex min-h-0 flex-1 flex-col"
        style={{ minWidth: `min(${TERMINAL_MIN_WIDTH}px, 50%)` }}
      >
        <Workspace strip={strip} folder={folder} filesShown={folder !== null && filePanelOpen} />
      </div>
      {folder !== null && <FilePanel open={filePanelOpen} {...folder} />}
      {folder !== null && <FilePanelToggle />}
    </div>
  )
}

/** The empty page, shown when the main area shows no other page. */
export function NoSession() {
  const t = useMessages()
  // This computer's, or another computer's in its group.
  const hasProjects = useAppStore((state) => state.projects.length > 0)
  const hasRemoteProjects = useRemoteStore(
    (state) => state.remote?.computers.some((computer) => computer.projects.length > 0) === true,
  )
  const addProject = useAppStore((state) => state.addProject)
  return (
    <>
      {/* The main area's part of the window's top row, which drags the window. */}
      <div className="absolute inset-x-0 top-0 h-11.5 [app-region:drag]" />
      <Empty className="flex-1" data-testid="no-session">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <SquareTerminalIcon />
          </EmptyMedia>
          <EmptyTitle>{t.sessions.none}</EmptyTitle>
          <EmptyDescription>
            {hasProjects || hasRemoteProjects
              ? t.sessions.startFromProject
              : t.sessions.addProjectFirst}
          </EmptyDescription>
        </EmptyHeader>
        {!hasProjects && !hasRemoteProjects && (
          <EmptyContent>
            <Button onClick={() => void addProject()}>
              <FolderPlusIcon />
              {t.projects.add}
            </Button>
          </EmptyContent>
        )}
      </Empty>
    </>
  )
}
