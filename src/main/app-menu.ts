import { Menu, type MenuItemConstructorOptions } from 'electron'
import type { SessionCommand } from '../shared/ipc'

/** A command on the panes of the row of tabs shown. */
export type SplitCommand = Extract<
  SessionCommand,
  | 'split-right'
  | 'split-down'
  | 'select-split-left'
  | 'select-split-right'
  | 'select-split-up'
  | 'select-split-down'
  | 'move-divider-left'
  | 'move-divider-right'
  | 'move-divider-up'
  | 'move-divider-down'
  | 'equalize-splits'
  | 'toggle-split-zoom'
>

export interface AppMenuActions {
  /** Shows the settings' About page in the window. */
  showAbout(): void
  /** Shows the settings in the window. */
  showSettings(): void
  addProject(): void
  /** Opens a new chat with the default agent, or the agent menu when none is usable. */
  newChat(): void
  /** Closes the tab shown in the window: its session, or its file. */
  closeSession(): void
  selectNextSession(): void
  selectPreviousSession(): void
  /** Shows the page shown before the current one: a session, an Issues page or the settings. */
  goBack(): void
  /** Shows the page shown after the current one, after going back. */
  goForward(): void
  /** Splits, focuses, resizes or zooms the panes of the row of tabs shown. */
  splitCommand(command: SplitCommand): void
  /** Whether the sidebar is expanded: the View menu offers to hide it, or else to show it. */
  sidebarOpen: boolean
  toggleSidebar(): void
  /** Whether the file panel is shown: the View menu offers to hide it, or else to show it. */
  filePanelOpen: boolean
  toggleFilePanel(): void
  /** Ends all background sessions and quits Hoot. */
  quitAndEndSessions?: () => void
  includeDeveloperItems: boolean
}

/**
 * The menu bar. Its session, sidebar, file panel and settings commands are
 * also handled in the window, which receives their key presses first (see
 * the renderer's session shortcuts and the sidebar's ⌘B); ⌘1–⌘9 have no menu
 * items and work only there. The split commands are named, and have the
 * keys, as Ghostty's: with ⌘ only, as on Windows Ctrl and D ends a shell's
 * input.
 */
export function appMenuTemplate(
  actions: AppMenuActions,
  platform: NodeJS.Platform = process.platform,
): MenuItemConstructorOptions[] {
  const viewItems: MenuItemConstructorOptions[] = actions.includeDeveloperItems
    ? [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }]
    : []
  const split = (label: string, accelerator: string, command: SplitCommand) => ({
    label,
    accelerator,
    click: () => actions.splitCommand(command),
  })
  return [
    {
      // The app menu macOS apps have, with Settings… after About. About shows
      // the settings' About page, not macOS's About panel.
      role: 'appMenu',
      submenu: [
        { label: 'About Hoot', click: () => actions.showAbout() },
        { type: 'separator' },
        { label: 'Settings…', accelerator: 'CmdOrCtrl+,', click: () => actions.showSettings() },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
        ...(actions.quitAndEndSessions
          ? [
              {
                label: 'End All Sessions and Quit',
                // Only ⌥⌘Q on macOS: elsewhere Ctrl+Alt is AltGr, and AltGr+Q
                // types @ on many keyboards, as in a terminal.
                ...(platform === 'darwin' ? { accelerator: 'Cmd+Alt+Q' } : {}),
                click: () => actions.quitAndEndSessions?.(),
              },
            ]
          : []),
      ],
    },
    {
      label: 'File',
      submenu: [
        { label: 'Add Project…', accelerator: 'CmdOrCtrl+O', click: () => actions.addProject() },
        { type: 'separator' },
        { label: 'New Chat', accelerator: 'CmdOrCtrl+N', click: () => actions.newChat() },
        { type: 'separator' },
        split('Split Right', 'Cmd+D', 'split-right'),
        split('Split Down', 'Cmd+Shift+D', 'split-down'),
        { type: 'separator' },
        // Replaces Close Window: the window's close button and Quit still quit Hoot.
        { label: 'Close Tab', accelerator: 'CmdOrCtrl+W', click: () => actions.closeSession() },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        ...viewItems,
        {
          label: actions.sidebarOpen ? 'Hide Sidebar' : 'Show Sidebar',
          accelerator: 'CmdOrCtrl+B',
          click: () => actions.toggleSidebar(),
        },
        {
          label: actions.filePanelOpen ? 'Hide Files' : 'Show Files',
          accelerator: 'CmdOrCtrl+Shift+E',
          click: () => actions.toggleFilePanel(),
        },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      role: 'windowMenu',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        { type: 'separator' },
        { label: 'Back', accelerator: 'CmdOrCtrl+[', click: () => actions.goBack() },
        { label: 'Forward', accelerator: 'CmdOrCtrl+]', click: () => actions.goForward() },
        { type: 'separator' },
        {
          label: 'Select Next Session',
          accelerator: 'CmdOrCtrl+Shift+]',
          click: () => actions.selectNextSession(),
        },
        {
          label: 'Select Previous Session',
          accelerator: 'CmdOrCtrl+Shift+[',
          click: () => actions.selectPreviousSession(),
        },
        { type: 'separator' },
        split('Toggle Split Zoom', 'Cmd+Shift+Enter', 'toggle-split-zoom'),
        {
          label: 'Select Split',
          submenu: [
            split('Select Split Above', 'Cmd+Alt+Up', 'select-split-up'),
            split('Select Split Below', 'Cmd+Alt+Down', 'select-split-down'),
            split('Select Split Left', 'Cmd+Alt+Left', 'select-split-left'),
            split('Select Split Right', 'Cmd+Alt+Right', 'select-split-right'),
          ],
        },
        {
          label: 'Resize Split',
          submenu: [
            split('Equalize Splits', 'Cmd+Ctrl+=', 'equalize-splits'),
            { type: 'separator' },
            split('Move Divider Up', 'Cmd+Ctrl+Up', 'move-divider-up'),
            split('Move Divider Down', 'Cmd+Ctrl+Down', 'move-divider-down'),
            split('Move Divider Left', 'Cmd+Ctrl+Left', 'move-divider-left'),
            split('Move Divider Right', 'Cmd+Ctrl+Right', 'move-divider-right'),
          ],
        },
        { type: 'separator' },
        { role: 'front' },
      ],
    },
  ]
}

export function buildAppMenu(actions: AppMenuActions): Menu {
  return Menu.buildFromTemplate(appMenuTemplate(actions))
}

/**
 * The menu bar while the database cannot be opened, when the window only
 * says why: no projects, sessions, sidebar or settings to act on, so only the
 * app's own items, editing (for copying the error) and the window's items.
 */
export function databaseErrorMenuTemplate(): MenuItemConstructorOptions[] {
  return [{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]
}

export function buildDatabaseErrorMenu(): Menu {
  return Menu.buildFromTemplate(databaseErrorMenuTemplate())
}
