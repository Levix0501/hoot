import { CopyIcon, FolderOpenIcon, XIcon } from 'lucide-react'
import { fileManagerName } from '../../../shared/file-manager'
import type { PanelFolder } from '../../../shared/files'
import { isRemotePath } from '../../../shared/remote'
import { api } from '../../lib/api'
import { useMessages } from '../../lib/messages'
import { focusAfterOverlay } from '../../store/app-store'
import { ContextMenuContent, ContextMenuItem, ContextMenuSeparator } from '../ui/context-menu'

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
          <FolderOpenIcon />
          {t.common.revealIn(fileManagerName(api.platform))}
        </ContextMenuItem>
      )}
      <ContextMenuItem
        onClick={() => api.copyFilePath(folder, entry)}
        data-testid={`${testId}-copy-path`}
      >
        <CopyIcon />
        {t.common.copyPath}
      </ContextMenuItem>
    </>
  )
}

/**
 * The context menu of a file's tab: where the file is, as in the menu of its
 * row in the file panel's tree, and Close, which closes the tab as its close
 * button does.
 */
export function FileTabMenu({
  folder,
  path,
  onClose,
}: {
  folder: PanelFolder
  path: string
  onClose: () => void
}) {
  const t = useMessages()
  return (
    <ContextMenuContent
      // It lies partly over the window's top row, which drags the window, and
      // takes the pointer there too.
      className="w-auto min-w-36 [app-region:no-drag]"
      finalFocus={focusAfterOverlay}
    >
      <EntryLocationItems folder={folder} entry={path} testId="file-tab-context" />
      <ContextMenuSeparator />
      <ContextMenuItem onClick={onClose} data-testid="file-tab-context-close">
        <XIcon />
        {t.common.close}
      </ContextMenuItem>
    </ContextMenuContent>
  )
}
