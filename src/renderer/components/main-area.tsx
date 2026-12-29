import { ComputerTerminal01Icon, FolderPlusIcon } from '@hugeicons/core-free-icons'
import { useEffect } from 'react'
import { CHATS_FOLDER } from '../../shared/files'
import { useMessages } from '../lib/messages'
import { cn } from '../lib/utils'
import { useAppStore } from '../store/app-store'
import { useFilesStore } from '../store/files-store'
import { FloatingFilePanel } from './files/floating-file-panel'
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
import { useMainRow, useShownRow, type MainRow } from './use-main-row'

/**
 * The two sides of a row of tabs: for a folder, the session of an agent there
 * on the left (see `LeftSide`), and on the right the row's panes and the
 * folder's file tree (see `RightSide`), as many of them as there are columns
 * for (see `shownSides`), and over them the tree while it is out for want of
 * one (see `FloatingFilePanel`); for no folder, its panes alone. The files open
 * in the row on screen are looked at again as the window gets the focus, and
 * followed on disk, also those of a folder on another computer, which that
 * computer follows.
 */
function RowSidesPage({ strip, folder }: MainRow) {
  const { layout, shown } = useShownRow({ strip, folder })
  const showFolder = useFilesStore((state) => state.showFolder)

  useEffect(() => {
    showFolder(folder ?? CHATS_FOLDER)
    return () => showFolder(null)
  }, [folder, showFolder])

  return (
    <>
      {folder !== null && shown.left && <LeftSide folder={folder} />}
      <RightSide strip={strip} folder={folder} layout={layout} shown={shown} />
      {folder !== null && (
        <FloatingFilePanel folder={folder} docked={shown.tree} allowed={shown.file} />
      )}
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
  const row = useMainRow()

  return (
    <MainFrame>
      {row === null ? <NoSession /> : <RowSidesPage key={row.strip} {...row} />}
    </MainFrame>
  )
}
