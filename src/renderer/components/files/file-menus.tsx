import { Copy01Icon, Edit03Icon, FolderOpenIcon } from '@hugeicons/core-free-icons'
import { fileManagerName } from '../../../shared/file-manager'
import { isOutsidePath, type PanelFolder } from '../../../shared/files'
import { isRemotePath } from '../../../shared/remote'
import { api } from '../../lib/api'
import { useMessages } from '../../lib/messages'
import { focusAfterOverlay } from '../../store/app-store'
import { useFilesStore } from '../../store/files-store'
import type { PaneTab } from '../../store/pane-layout'
import { Icon } from '../icon'
import { TabMenu } from '../tab-menus'
import { ContextMenuItem } from '../ui/context-menu'

/**
 * The items of a context menu that lead to where an entry of a folder is, the
 * same in the file panel's tree and on a file's tab: Reveal in Finder (File
 * Explorer on Windows), unless the folder is on another computer, and Copy
 * Path, which gives the path there for one that is. `testId` is the prefix of
 * the items' test ids.
 */
export function EntryLocationItems({
  folder,
  entry,
  testId,
}: {
  folder: PanelFolder
  entry: string
  testId: string
}) {
  const t = useMessages()
  return (
    <>
      {!isRemotePath(folder.projectRoot) && (
        <ContextMenuItem
          onClick={() => api.revealFile(folder, entry)}
          data-testid={`${testId}-reveal`}
        >
          <Icon icon={FolderOpenIcon} />
          {t.common.revealIn(fileManagerName(api.platform))}
        </ContextMenuItem>
      )}
      <ContextMenuItem
        onClick={() => api.copyFilePath(folder, entry)}
        data-testid={`${testId}-copy-path`}
      >
        <Icon icon={Copy01Icon} />
        {t.common.copyPath}
      </ContextMenuItem>
    </>
  )
}

/**
 * Where the keyboard focus goes as the menu of a file's tab closes: to the
 * dialog Rename… opened, which takes it, or else where it goes after a menu.
 */
function focusAfterFileMenu(): HTMLElement | boolean {
  return useFilesStore.getState().renaming === null ? focusAfterOverlay() : false
}

/**
 * The context menu of a file's tab: Rename… for a file of the folder; what
 * leads to where the file is, as in the menu of its row in the file panel's
 * tree; and what closes tabs (see `TabMenu`).
 */
export function FileTabMenu({
  folder,
  path,
  strip,
  tab,
}: {
  folder: PanelFolder
  path: string
  strip: string
  tab: PaneTab
}) {
  const t = useMessages()
  const startRenaming = useFilesStore((state) => state.startRenaming)
  const testId = 'file-tab-context'
  return (
    <TabMenu strip={strip} tab={tab} testId={testId} finalFocus={focusAfterFileMenu}>
      {!isOutsidePath(path) && (
        <ContextMenuItem
          onClick={() => startRenaming(folder, path)}
          data-testid={`${testId}-rename`}
        >
          <Icon icon={Edit03Icon} />
          {t.files.rename}
        </ContextMenuItem>
      )}
      <EntryLocationItems folder={folder} entry={path} testId={testId} />
    </TabMenu>
  )
}
