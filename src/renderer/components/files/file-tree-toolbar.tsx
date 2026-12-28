import {
  FilePlusIcon,
  FolderPlusIcon,
  ListChevronsDownUpIcon,
  LocateFixedIcon,
  SearchIcon,
} from '@hugeicons/core-free-icons'
import type { ComponentProps, ReactNode } from 'react'
import { folderKey, isOutsidePath, type PanelFolder } from '../../../shared/files'
import { useMessages } from '../../lib/messages'
import { useAppStore } from '../../store/app-store'
import { folderTree } from '../../store/files-store'
import { lookAtFolder } from '../../store/folder-listing'
import { Icon } from '../icon'
import { BUTTON_CLASS, NavigationButton } from '../navigation-button'
import { Button } from '../ui/button'
import { TooltipProvider } from '../ui/tooltip'

/** The file of a folder that the focused pane shows, by its path; `null` while it shows none of them. */
function useShownFile(folder: PanelFolder): string | null {
  const key = folderKey(folder)
  return useAppStore(({ currentPage: page }) =>
    page?.kind === 'file' && folderKey(page.folder) === key && !isOutsidePath(page.path)
      ? page.path
      : null,
  )
}

/** A button of the toolbar: an icon, named by the tooltip below it. */
function ToolbarButton({
  label,
  testId,
  children,
  ...button
}: {
  label: string
  testId: string
  children: ReactNode
} & Pick<ComponentProps<typeof Button>, 'disabled' | 'onClick' | 'onPointerEnter'>) {
  return (
    <NavigationButton label={label}>
      <Button
        variant="ghost"
        size="icon-sm"
        className={BUTTON_CLASS}
        aria-label={label}
        data-testid={testId}
        {...button}
      >
        {children}
      </Button>
    </NavigationButton>
  )
}

/**
 * The buttons above the file panel's tree. The two at their start make a file
 * or a folder: a row of the tree takes its name, in the folder selected there
 * or beside the file selected, and at the top while nothing is. At their end,
 * one finds a file by its name, in the dialog that a new tab opens too, one
 * shows where in the tree the file of the focused pane is, and one collapses
 * every folder. The first icon stands under the project's icon, over those of
 * the tree's rows, and the last under that of the button that hides the panel.
 */
export function FileTreeToolbar({ folder }: { folder: PanelFolder }) {
  const t = useMessages()
  const tree = folderTree(folder)
  const shownFile = useShownFile(folder)
  const startOpeningFile = useAppStore((state) => state.startOpeningFile)
  return (
    <TooltipProvider delay={700} timeout={300}>
      <div className="flex shrink-0 items-center gap-0.5 ps-2.5 pe-2 pb-1">
        <ToolbarButton
          label={t.files.toolbar.newFile}
          testId="file-toolbar-new-file"
          onClick={() => void tree.startCreating('file')}
        >
          <Icon icon={FilePlusIcon} />
        </ToolbarButton>
        <ToolbarButton
          label={t.files.toolbar.newFolder}
          testId="file-toolbar-new-folder"
          onClick={() => void tree.startCreating('folder')}
        >
          <Icon icon={FolderPlusIcon} />
        </ToolbarButton>
        <div className="flex-1" />
        <ToolbarButton
          label={t.files.toolbar.findFile}
          testId="file-toolbar-find"
          onPointerEnter={() => lookAtFolder(folder)}
          onClick={() => startOpeningFile(folder)}
        >
          <Icon icon={SearchIcon} />
        </ToolbarButton>
        <ToolbarButton
          label={t.files.toolbar.revealFile}
          testId="file-toolbar-reveal"
          disabled={shownFile === null}
          onClick={() => {
            if (shownFile !== null) void tree.reveal(shownFile)
          }}
        >
          <Icon icon={LocateFixedIcon} />
        </ToolbarButton>
        <ToolbarButton
          label={t.files.toolbar.collapseFolders}
          testId="file-toolbar-collapse"
          onClick={() => tree.collapseAll()}
        >
          <Icon icon={ListChevronsDownUpIcon} />
        </ToolbarButton>
      </div>
    </TooltipProvider>
  )
}
