import { cn } from 'cn'
import { useEffect } from 'react'
import { BrowserLayer } from './components/browser/browser-layer'
import { AddComputerDialog, PairingCodeDialog } from './components/computer-dialogs'
import { CreateProjectDialog } from './components/create-project-dialog'
import { DeleteArchivedSessionDialog } from './components/delete-archived-session-dialog'
import { DeleteWorktreeDialog } from './components/delete-worktree-dialog'
import { EditProjectDialog } from './components/edit-project-dialog'
import { DiscardChangesDialog } from './components/files/discard-changes-dialog'
import { DeleteEntriesDialog } from './components/files/file-panel'
import { FloatingBackdrop } from './components/floating-backdrop'
import { MainArea } from './components/main-area'
import { MAIN_CARD_TOP } from './components/main-card'
import { NewWorktreeDialog } from './components/new-worktree-dialog'
import { OpenFileDialog } from './components/open-file-dialog'
import { ProjectSidebar } from './components/project-sidebar'
import { QuitDialog } from './components/quit-dialog'
import { RemoveWorktreeDialog } from './components/remove-worktree-dialog'
import {
  RenameFileDialog,
  RenameSavedSessionDialog,
  RenameSessionDialog,
} from './components/rename-dialogs'
import { SettingsView, settingsCardTop } from './components/settings/settings-view'
import { sidebarWidthStyle } from './components/sidebar-resize-handle'
import { SidebarProvider } from './components/ui/sidebar'
import { TooltipProvider } from './components/ui/tooltip'
import { useFileTreeShown } from './components/use-main-row'
import { WindowNavigation } from './components/window-navigation'
import { api } from './lib/api'
import { useMarkdownDrops } from './lib/markdown-drops'
import { useMessages } from './lib/messages'
import { sessionShortcut } from '../shared/session-shortcuts'
import { Toasts } from './lib/toast'
import { focusAfterOverlay, sidebarShown, useAppStore } from './store/app-store'
import { useFilesStore } from './store/files-store'
import { isSettingsPage } from './store/page-history'
import { besideSidebar, sidebarDocks } from './store/window-columns'

/**
 * While the sidebar's edge is held, the pointer shows the resize cursor
 * wherever it is and no text is selected. Unlike the resizing below, this
 * lasts until the pointer is let go of, so the cursor keeps to the edge while
 * the sidebar slides out and back in, which the width does not follow.
 */
const SIDEBAR_EDGE_DRAGGING_CLASS =
  'data-edge-dragging:select-none data-edge-dragging:**:cursor-col-resize!'

/**
 * While the width follows the pointer, the sidebar and the space it takes
 * beside the main area take each width at once instead of sliding to it.
 */
const SIDEBAR_RESIZING_CLASS =
  'data-resizing:**:data-[slot=sidebar-container]:transition-none data-resizing:**:data-[slot=sidebar-gap]:transition-none'

/** Where the sidebar comes out over the page, it takes no space beside it. */
const SIDEBAR_FLOATS_CLASS = 'data-sidebar-floats:**:data-[slot=sidebar-gap]:w-0'

/**
 * Handles the session shortcuts (⌘1–⌘9, ⌘⇧], ⌘⇧[, ⌘[, ⌘], ⌘T and ⌘W), the
 * split shortcuts (⌘D, ⌘⇧D, ⌘⌥ and ⌘⌃ with an arrow, ⌘⌃= and ⌘⇧↩), ⌘, for
 * the settings and ⌘⇧E for the file panel wherever the keyboard focus is in
 * the window, terminals, editors and text fields included. The window
 * receives these key presses before the application menu does; handling
 * them here keeps them from reaching the menu, a text field, an editor, or
 * the terminal and its program.
 */
function useSessionShortcuts(): void {
  const runShortcut = useAppStore((state) => state.runShortcut)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const shortcut = sessionShortcut(event)
      if (!shortcut) return
      event.preventDefault()
      event.stopPropagation()
      runShortcut(shortcut)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [runShortcut])
}

export function App() {
  const initialize = useAppStore((state) => state.initialize)
  const sidebarOpen = useAppStore(sidebarShown)
  const setSidebarOpen = useAppStore((state) => state.setSidebarOpen)
  const sidebarWidth = useAppStore((state) => state.sidebarWidth)
  const sidebarResizing = useAppStore((state) => state.sidebarResizing)
  const sidebarEdgeDragging = useAppStore((state) => state.sidebarEdgeDragging)
  const columns = useAppStore((state) => state.columns)
  const treeOpen = useFilesStore((state) => state.layout.open)
  const filesShown = useFileTreeShown()
  const settingsShown = useAppStore((state) => isSettingsPage(state.currentPage))
  useEffect(() => {
    void initialize()
  }, [initialize])
  // The application menu offers to hide what shows.
  useEffect(
    () => api.tellShownPanels({ sidebar: sidebarOpen, files: filesShown }),
    [sidebarOpen, filesShown],
  )
  useSessionShortcuts()
  useMarkdownDrops()
  // Draws the whole window again in a language picked meanwhile, with what
  // reads `messages()` as it is drawn, without following the language itself.
  useMessages()

  return (
    <TooltipProvider>
      {/*
        ⌘B, the sidebar's trigger and View > Hide Sidebar collapse and expand
        the sidebar, and dragging its edge resizes it. The settings take the
        place of the sidebar, the main area and the navigation, which come
        back as they were when the settings are left.
      */}
      <SidebarProvider
        open={sidebarOpen}
        onOpenChange={setSidebarOpen}
        data-edge-dragging={sidebarEdgeDragging || undefined}
        data-resizing={sidebarResizing || undefined}
        data-sidebar-floats={!sidebarDocks(columns) || undefined}
        // A stacking context of its own, as Base UI asks of an app's root: the
        // menus and dialogs, which it puts at the end of the page, then lie
        // over the sidebar, the navigation and the terminals, whatever their
        // z-index, so a click outside an open menu lands on the menu's
        // backdrop and only closes it. The toasts are outside, and stay on top.
        className={cn(
          'isolate h-svh overflow-hidden',
          SIDEBAR_EDGE_DRAGGING_CLASS,
          SIDEBAR_RESIZING_CLASS,
          SIDEBAR_FLOATS_CLASS,
        )}
        style={
          {
            '--sidebar-width': sidebarWidthStyle(sidebarWidth, besideSidebar(columns, treeOpen)),
          } as React.CSSProperties
        }
      >
        {settingsShown ? (
          <SettingsView />
        ) : (
          <>
            {/*
              The window's top row, and below it the sidebar, both on the
              window's frame, and the main area, cards on it. Clipped rather
              than hidden: what lies past its edges, such as the main area's
              right side while it slides in, cannot scroll it into view, as a tab
              scrolling itself into view would. The top row and the sidebar get
              the sidebar's width through these two, which have to ask for it
              (see `--sidebar-width` in index.css).
            */}
            <div className="flex min-w-0 flex-1 flex-col overflow-clip [--sidebar-width:inherit]">
              <WindowNavigation />
              <div className="flex min-h-0 flex-1 [--sidebar-width:inherit]">
                <ProjectSidebar />
                <MainArea />
              </div>
            </div>
          </>
        )}
        {/*
          Outside what the settings take the place of, so that the browser
          tabs' pages last while they show; inside the root's stacking
          context, so that what is drawn over panes lies over the pages too.
        */}
        <BrowserLayer />
        <FloatingBackdrop />
      </SidebarProvider>
      <RenameSessionDialog />
      <RenameSavedSessionDialog />
      <RenameFileDialog />
      <DeleteArchivedSessionDialog />
      <NewWorktreeDialog />
      <OpenFileDialog />
      <RemoveWorktreeDialog />
      <DeleteWorktreeDialog />
      <CreateProjectDialog />
      <EditProjectDialog />
      <AddComputerDialog />
      <PairingCodeDialog />
      <DiscardChangesDialog finalFocus={focusAfterOverlay} />
      <DeleteEntriesDialog />
      <QuitDialog />
      <Toasts top={settingsShown ? settingsCardTop(columns) + 49 : MAIN_CARD_TOP + 55} />
    </TooltipProvider>
  )
}
