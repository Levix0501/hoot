import { Menu, type MenuItemConstructorOptions } from 'electron'
import { messages } from '../shared/i18n/messages'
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
  /** Looks for a newer version of Hoot; absent from a Hoot that does not update itself. */
  checkForUpdates?: () => void
  /** Shows the settings in the window. */
  showSettings(): void
  addProject(): void
  /** Opens a new tab in the row of tabs shown. */
  newTab(): void
  /** Closes the tab shown in the window: its session, or its file. */
  closeSession(): void
  selectNextSession(): void
  selectPreviousSession(): void
  /** Shows the page shown before the current one: a session, the Tasks page or the settings. */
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
  /** Shows the session shown in the window as a chat, or its terminal again. */
  toggleChat(): void
  /** Ends all background sessions and quits Hoot. */
  quitAndEndSessions?: () => void
  includeDeveloperItems: boolean
}

/**
 * The macOS items the app menu has beside Hoot's own. Like every item that
 * macOS or Electron carries out, they have labels of Hoot's: Electron's are
 * in English only.
 */
function macAppItems(): MenuItemConstructorOptions[] {
  const { menu } = messages()
  return [
    { role: 'services', label: menu.services },
    { type: 'separator' },
    { role: 'hide', label: menu.hide },
    { role: 'hideOthers', label: menu.hideOthers },
    { role: 'unhide', label: menu.showAll },
    { type: 'separator' },
    { role: 'quit', label: menu.quit },
  ]
}

/**
 * The Edit menu, with the items of Electron's. Only macOS shows the menu bar:
 * elsewhere Electron's own menu does, for its keys.
 */
function editMenu(platform: NodeJS.Platform): MenuItemConstructorOptions {
  if (platform !== 'darwin') return { role: 'editMenu' }
  const { menu } = messages()
  return {
    role: 'editMenu',
    label: menu.edit,
    submenu: [
      { role: 'undo', label: menu.undo },
      { role: 'redo', label: menu.redo },
      { type: 'separator' },
      { role: 'cut', label: menu.cut },
      { role: 'copy', label: menu.copy },
      { role: 'paste', label: menu.paste },
      { role: 'pasteAndMatchStyle', label: menu.pasteAndMatchStyle },
      { role: 'delete', label: menu.delete },
      { role: 'selectAll', label: menu.selectAll },
      { type: 'separator' },
      {
        label: menu.substitutions,
        submenu: [
          { role: 'showSubstitutions', label: menu.showSubstitutions },
          { type: 'separator' },
          { role: 'toggleSmartQuotes', label: menu.smartQuotes },
          { role: 'toggleSmartDashes', label: menu.smartDashes },
          { role: 'toggleTextReplacement', label: menu.textReplacement },
        ],
      },
      {
        label: menu.speech,
        submenu: [
          { role: 'startSpeaking', label: menu.startSpeaking },
          { role: 'stopSpeaking', label: menu.stopSpeaking },
        ],
      },
    ],
  }
}

/**
 * The menu bar, in the interface's language as it is now. Its session,
 * sidebar, file panel and settings commands are also handled in the window,
 * which receives their key presses first (see the renderer's session
 * shortcuts and the sidebar's ⌘B); ⌘1–⌘9 have no menu items and work only
 * there. The split commands are named, and have the keys, as Ghostty's. Like
 * New Tab, they have them with ⌘ only, as on Windows Ctrl and D ends a
 * shell's input, and Ctrl and T is the shell's too.
 */
export function appMenuTemplate(
  actions: AppMenuActions,
  platform: NodeJS.Platform = process.platform,
): MenuItemConstructorOptions[] {
  const { menu } = messages()
  const viewItems: MenuItemConstructorOptions[] = actions.includeDeveloperItems
    ? [
        { role: 'reload', label: menu.reload },
        { role: 'toggleDevTools', label: menu.toggleDevTools },
        { type: 'separator' },
      ]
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
        { label: menu.about, click: () => actions.showAbout() },
        ...(actions.checkForUpdates
          ? [{ label: menu.checkForUpdates, click: () => actions.checkForUpdates?.() }]
          : []),
        { type: 'separator' },
        { label: menu.settings, accelerator: 'CmdOrCtrl+,', click: () => actions.showSettings() },
        { type: 'separator' },
        ...macAppItems(),
        ...(actions.quitAndEndSessions
          ? [
              {
                label: menu.endSessionsAndQuit,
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
      label: menu.file,
      submenu: [
        { label: menu.addProject, accelerator: 'CmdOrCtrl+O', click: () => actions.addProject() },
        { label: menu.newTab, accelerator: 'Cmd+T', click: () => actions.newTab() },
        { type: 'separator' },
        split(menu.splitRight, 'Cmd+D', 'split-right'),
        split(menu.splitDown, 'Cmd+Shift+D', 'split-down'),
        { type: 'separator' },
        // Replaces Close Window: the window's close button and Quit still quit Hoot.
        { label: menu.closeTab, accelerator: 'CmdOrCtrl+W', click: () => actions.closeSession() },
      ],
    },
    editMenu(platform),
    {
      label: menu.view,
      submenu: [
        ...viewItems,
        {
          label: actions.sidebarOpen ? menu.hideSidebar : menu.showSidebar,
          accelerator: 'CmdOrCtrl+B',
          click: () => actions.toggleSidebar(),
        },
        {
          label: actions.filePanelOpen ? menu.hideFiles : menu.showFiles,
          accelerator: 'CmdOrCtrl+Shift+E',
          click: () => actions.toggleFilePanel(),
        },
        {
          label: menu.toggleChat,
          accelerator: 'CmdOrCtrl+Shift+J',
          click: () => actions.toggleChat(),
        },
        { type: 'separator' },
        { role: 'togglefullscreen', label: menu.toggleFullScreen },
      ],
    },
    {
      role: 'windowMenu',
      label: menu.window,
      submenu: [
        { role: 'minimize', label: menu.minimize },
        { role: 'zoom', label: menu.zoom },
        { type: 'separator' },
        { label: menu.back, accelerator: 'CmdOrCtrl+[', click: () => actions.goBack() },
        { label: menu.forward, accelerator: 'CmdOrCtrl+]', click: () => actions.goForward() },
        { type: 'separator' },
        {
          label: menu.nextSession,
          accelerator: 'CmdOrCtrl+Shift+]',
          click: () => actions.selectNextSession(),
        },
        {
          label: menu.previousSession,
          accelerator: 'CmdOrCtrl+Shift+[',
          click: () => actions.selectPreviousSession(),
        },
        { type: 'separator' },
        split(menu.toggleSplitZoom, 'Cmd+Shift+Enter', 'toggle-split-zoom'),
        {
          label: menu.selectSplit,
          submenu: [
            split(menu.selectSplitAbove, 'Cmd+Alt+Up', 'select-split-up'),
            split(menu.selectSplitBelow, 'Cmd+Alt+Down', 'select-split-down'),
            split(menu.selectSplitLeft, 'Cmd+Alt+Left', 'select-split-left'),
            split(menu.selectSplitRight, 'Cmd+Alt+Right', 'select-split-right'),
          ],
        },
        {
          label: menu.resizeSplit,
          submenu: [
            split(menu.equalizeSplits, 'Cmd+Ctrl+=', 'equalize-splits'),
            { type: 'separator' },
            split(menu.moveDividerUp, 'Cmd+Ctrl+Up', 'move-divider-up'),
            split(menu.moveDividerDown, 'Cmd+Ctrl+Down', 'move-divider-down'),
            split(menu.moveDividerLeft, 'Cmd+Ctrl+Left', 'move-divider-left'),
            split(menu.moveDividerRight, 'Cmd+Ctrl+Right', 'move-divider-right'),
          ],
        },
        { type: 'separator' },
        { role: 'front', label: menu.bringAllToFront },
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
export function databaseErrorMenuTemplate(
  platform: NodeJS.Platform = process.platform,
): MenuItemConstructorOptions[] {
  if (platform !== 'darwin') {
    return [{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]
  }
  const { menu } = messages()
  return [
    {
      role: 'appMenu',
      submenu: [{ role: 'about', label: menu.about }, { type: 'separator' }, ...macAppItems()],
    },
    editMenu(platform),
    {
      role: 'windowMenu',
      label: menu.window,
      submenu: [
        { role: 'minimize', label: menu.minimize },
        { role: 'zoom', label: menu.zoom },
        { type: 'separator' },
        { role: 'front', label: menu.bringAllToFront },
      ],
    },
  ]
}

export function buildDatabaseErrorMenu(): Menu {
  return Menu.buildFromTemplate(databaseErrorMenuTemplate())
}
