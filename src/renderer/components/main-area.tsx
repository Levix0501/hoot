import { ComputerTerminal01Icon, FolderPlusIcon } from '@hugeicons/core-free-icons'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { FILE_TREE_WIDTH } from '../../shared/file-panel'
import { CHATS_FOLDER } from '../../shared/files'
import { useMessages } from '../lib/messages'
import { cn } from '../lib/utils'
import { shownRow, useAppStore } from '../store/app-store'
import { useFilesStore } from '../store/files-store'
import { rightFits, shownSides } from '../store/row-sides'
import { Icon } from './icon'
import { LeftSide } from './left-side'
import { CARD_CLASS, MainFrame } from './main-card'
import { RightSide } from './right-side'
import { Button } from './ui/button'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from './ui/empty'
import { useShownLayout } from './workspace'

/** The row the main area shows, by its key and its folder, which is `null` for the row of no folder. */
interface Row {
  strip: string
  projectRoot: string | null
  worktreePath: string | null
}

/**
 * The two sides of a row of tabs: for a folder, the session of an agent there
 * on the left (see `LeftSide`), and on the right the row's panes and the
 * folder's file tree (see `RightSide`); for no folder, its panes alone. The
 * files open in the row on screen are looked at again as the window gets the
 * focus, and followed on disk, also those of a folder on another computer,
 * which that computer follows.
 */
function RowSidesPage({ strip, projectRoot, worktreePath }: Row) {
  const layout = useShownLayout(strip)
  const treeOpen = useFilesStore((state) => state.layout.open)
  const showFolder = useFilesStore((state) => state.showFolder)
  const kept = useAppStore((state) => state.rowSides[strip])
  const fits = useAppStore((state) => state.rightFits)
  const folder = useMemo(
    () => (projectRoot === null ? null : { projectRoot, worktreePath }),
    [projectRoot, worktreePath],
  )

  useEffect(() => {
    showFolder(folder ?? CHATS_FOLDER)
    return () => showFolder(null)
  }, [folder, showFolder])

  const panes = layout !== null
  const tree = folder !== null && treeOpen
  const zoomed = layout !== null && layout.zoomed !== null
  const shown = shownSides(kept, { folder: folder !== null, panes, tree, zoomed }, fits)
  return (
    <>
      {folder !== null && shown.left && <LeftSide folder={folder} beside={shown.right} />}
      <RightSide strip={strip} folder={folder} layout={layout} shown={{ ...shown, panes, tree }} />
    </>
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
 * a card without a page. The settings are shown in place of the main area,
 * not in it.
 */
export function MainArea() {
  const frame = useRef<HTMLElement>(null)
  const setRightFits = useAppStore((state) => state.setRightFits)
  const row = useAppStore(
    useShallow((state): Row | null => {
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

  // Before the window is drawn, so that no side shows for a moment without room for it.
  useLayoutEffect(() => {
    const main = frame.current
    if (main === null) return
    const measure = () =>
      setRightFits(rightFits(main.getBoundingClientRect().width, FILE_TREE_WIDTH.min))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(main)
    return () => observer.disconnect()
  }, [setRightFits])

  return (
    <MainFrame ref={frame}>
      {row === null ? <NoSession /> : <RowSidesPage key={row.strip} {...row} />}
    </MainFrame>
  )
}
