import { useEffect } from 'react'
import { folderKey, type PanelFolder } from '../../shared/files'
import { api } from '../lib/api'
import { useMarkdownDrops } from '../lib/markdown-drops'
import { cn } from '../lib/utils'
import { isUnsaved, useFilesStore, type FilesState } from '../store/files-store'
import { DiscardChangesDialog } from './files/discard-changes-dialog'
import { FileBody, FileEditProvider, FileViewToggle, viewToggle } from './files/file-views'

/**
 * The page of a document window, which shows one Markdown file outside the
 * projects' folders as a tab of the main window shows a file: the file's
 * name in the top row, which drags the window, with a dot while it has
 * unsaved changes and the button that shows its source or its preview at
 * the row's right end. Asked to close, the window saves the file's edits
 * first, or asks whether to discard those that could not be saved; it closes
 * once the file is closed.
 */
export function DocumentWindow({ folder, entry }: { folder: PanelFolder; entry: string }) {
  const key = folderKey(folder)
  const tab = useFilesStore((state) =>
    state.folders[key]?.tabs.find((candidate) => candidate.path === entry),
  )
  useMarkdownDrops()

  useEffect(() => {
    useFilesStore.getState().showDocument(folder, entry)
    const isOpen = (state: FilesState) =>
      state.folders[key]?.tabs.some((candidate) => candidate.path === entry) === true
    const stopClosing = useFilesStore.subscribe((state, previous) => {
      if (isOpen(previous) && !isOpen(state)) api.closeDocument()
    })
    const stopCloseRequests = api.onDocumentCloseRequested(
      () => void useFilesStore.getState().closeTab(key, entry),
    )
    // What changed while the window was in the background shows.
    const stopFocus = api.onWindowFocusChanged((focused) => {
      if (focused) useFilesStore.getState().refreshShown()
    })
    return () => {
      stopClosing()
      stopCloseRequests()
      stopFocus()
    }
  }, [folder, entry, key])

  const text = tab?.content.kind === 'text' ? tab.content.text : null
  const unsaved = text !== null && isUnsaved(text)
  const stuck = text !== null && (text.saveError !== null || text.conflict !== null || text.deleted)
  const toggle = tab === undefined ? null : viewToggle(tab)
  return (
    <div className="flex h-svh flex-col bg-background text-foreground">
      <div
        className="relative flex h-11.5 shrink-0 items-center pr-[calc(var(--window-controls-width)+--spacing(2))] [app-region:drag]"
        data-testid="document-top-row"
      >
        {/* In the middle of the window, clear of the traffic lights and the buttons. */}
        <div className="pointer-events-none absolute inset-y-0 inset-x-[max(84px,calc(var(--window-controls-width)+48px))] flex items-center justify-center gap-2 text-[13px] text-foreground/70 select-none">
          <span className="truncate" data-testid="document-name">
            {entry}
          </span>
          {unsaved && (
            <span
              aria-label="Unsaved changes"
              className={cn(
                'size-2 shrink-0 rounded-full',
                stuck ? 'bg-destructive' : 'bg-foreground/45',
              )}
              data-testid="document-unsaved"
            />
          )}
        </div>
        {tab !== undefined && toggle !== null && (
          <FileViewToggle
            folderId={key}
            path={entry}
            view={toggle.view}
            formatted={toggle.formatted}
          />
        )}
      </div>
      <FileEditProvider>
        <div className="flex min-h-0 flex-1 flex-col" data-testid="open-file" data-path={entry}>
          {tab !== undefined && <FileBody key={tab.id} folder={folder} tab={tab} />}
        </div>
      </FileEditProvider>
      <DiscardChangesDialog closing="window" />
    </div>
  )
}
