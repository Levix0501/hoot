import type { MenuItemConstructorOptions } from 'electron'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setLanguage } from '../shared/i18n/set-language'

vi.mock('electron', () => ({ Menu: { buildFromTemplate: vi.fn<() => void>() } }))

const { appMenuTemplate, databaseErrorMenuTemplate } = await import('./app-menu')

function setup(
  options: {
    sidebarOpen?: boolean
    filePanelOpen?: boolean
    updates?: boolean
    platform?: NodeJS.Platform
  } = {},
) {
  const calls: string[] = []
  const template = appMenuTemplate(
    {
      includeDeveloperItems: false,
      showAbout: () => calls.push('showAbout'),
      ...(options.updates ? { checkForUpdates: () => calls.push('checkForUpdates') } : {}),
      showSettings: () => calls.push('showSettings'),
      addProject: () => calls.push('addProject'),
      newTab: () => calls.push('newTab'),
      closeSession: () => calls.push('closeSession'),
      selectNextSession: () => calls.push('selectNextSession'),
      selectPreviousSession: () => calls.push('selectPreviousSession'),
      goBack: () => calls.push('goBack'),
      goForward: () => calls.push('goForward'),
      splitCommand: (command) => calls.push(command),
      sidebarOpen: options.sidebarOpen ?? true,
      toggleSidebar: () => calls.push('toggleSidebar'),
      filePanelOpen: options.filePanelOpen ?? false,
      toggleFilePanel: () => calls.push('toggleFilePanel'),
      toggleChat: () => calls.push('toggleChat'),
    },
    options.platform,
  )
  return { template, calls }
}

function submenu(item: MenuItemConstructorOptions | undefined): MenuItemConstructorOptions[] {
  const items = item?.submenu
  if (!Array.isArray(items))
    throw new Error(`${item?.label ?? item?.role ?? 'item'} has no submenu`)
  return items
}

/** The items that do something, wherever they are in the menus. */
function leaves(items: MenuItemConstructorOptions[]): MenuItemConstructorOptions[] {
  return items.flatMap((item) =>
    Array.isArray(item.submenu) ? leaves(item.submenu) : item.type === 'separator' ? [] : [item],
  )
}

function click(item: MenuItemConstructorOptions | undefined): void {
  const action = item?.click as (() => void) | undefined
  if (!action) throw new Error(`${item?.label ?? 'item'} has no action`)
  action()
}

describe('appMenuTemplate', () => {
  it('has Settings…, with Cmd+, between About Hoot and Services in the app menu', () => {
    const { template, calls } = setup()
    expect(template[0]?.role).toBe('appMenu')
    const app = submenu(template[0])
    expect(
      app.map((item) => [item.role ?? item.label ?? item.type, item.accelerator ?? null]),
    ).toEqual([
      ['About Hoot', null],
      ['separator', null],
      ['Settings…', 'CmdOrCtrl+,'],
      ['separator', null],
      ['services', null],
      ['separator', null],
      ['hide', null],
      ['hideOthers', null],
      ['unhide', null],
      ['separator', null],
      ['quit', null],
    ])
    click(app.find((item) => item.label === 'Settings…'))
    expect(calls).toEqual(['showSettings'])
  })

  it('shows the About page, not the panel of macOS, for About Hoot, the first item of the app menu', () => {
    const { template, calls } = setup()
    const about = submenu(template[0])[0]
    expect(about?.label).toBe('About Hoot')
    // A role would open the panel of macOS whatever the click does.
    expect(about?.role).toBeUndefined()
    expect(about?.accelerator).toBeUndefined()
    click(about)
    expect(calls).toEqual(['showAbout'])
  })

  it('has Check for Updates… below About Hoot in a Hoot that updates itself', () => {
    const { template, calls } = setup({ updates: true })
    const [about, check, separator] = submenu(template[0])
    expect(about?.label).toBe('About Hoot')
    expect(check?.label).toBe('Check for Updates…')
    expect(separator?.type).toBe('separator')
    click(check)
    expect(calls).toEqual(['checkForUpdates'])
  })

  it('has New Tab, the splits and Close Tab in place of Close Window in the File menu', () => {
    const { template, calls } = setup()
    const file = submenu(template.find((item) => item.label === 'File'))
    expect(file.map((item) => [item.label ?? item.type, item.accelerator ?? null])).toEqual([
      ['Create Project…', 'CmdOrCtrl+O'],
      ['New Tab', 'Cmd+T'],
      ['separator', null],
      ['Split Right', 'Cmd+D'],
      ['Split Down', 'Cmd+Shift+D'],
      ['separator', null],
      ['Close Tab', 'CmdOrCtrl+W'],
    ])
    expect(file.some((item) => item.role === 'close')).toBe(false)
    click(file.find((item) => item.label === 'New Tab'))
    click(file.find((item) => item.label === 'Split Down'))
    click(file.find((item) => item.label === 'Close Tab'))
    expect(calls).toEqual(['newTab', 'split-down', 'closeSession'])
  })

  it('selects the next and previous sessions from the Window menu', () => {
    const { template, calls } = setup()
    const window = submenu(template.find((item) => item.role === 'windowMenu'))
    const next = window.find((item) => item.label === 'Select Next Session')
    const previous = window.find((item) => item.label === 'Select Previous Session')
    expect(next?.accelerator).toBe('CmdOrCtrl+Shift+]')
    expect(previous?.accelerator).toBe('CmdOrCtrl+Shift+[')
    expect(window.map((item) => item.role).filter(Boolean)).toEqual(['minimize', 'zoom', 'front'])
    click(next)
    click(previous)
    expect(calls).toEqual(['selectNextSession', 'selectPreviousSession'])
  })

  it('goes back and forward from the Window menu, with Cmd+[ and Cmd+]', () => {
    const { template, calls } = setup()
    const window = submenu(template.find((item) => item.role === 'windowMenu'))
    const back = window.find((item) => item.label === 'Back')
    const forward = window.find((item) => item.label === 'Forward')
    expect(back?.accelerator).toBe('CmdOrCtrl+[')
    expect(forward?.accelerator).toBe('CmdOrCtrl+]')
    click(back)
    click(forward)
    expect(calls).toEqual(['goBack', 'goForward'])
  })

  it("selects, resizes and zooms splits from the Window menu, with Ghostty's keys", () => {
    const { template, calls } = setup()
    const window = submenu(template.find((item) => item.role === 'windowMenu'))
    const zoom = window.find((item) => item.label === 'Toggle Split Zoom')
    expect(zoom?.accelerator).toBe('Cmd+Shift+Enter')
    const select = submenu(window.find((item) => item.label === 'Select Split'))
    expect(select.map((item) => [item.label, item.accelerator])).toEqual([
      ['Select Split Above', 'Cmd+Alt+Up'],
      ['Select Split Below', 'Cmd+Alt+Down'],
      ['Select Split Left', 'Cmd+Alt+Left'],
      ['Select Split Right', 'Cmd+Alt+Right'],
    ])
    const resize = submenu(window.find((item) => item.label === 'Resize Split'))
    expect(resize.map((item) => [item.label ?? item.type, item.accelerator ?? null])).toEqual([
      ['Equalize Splits', 'Cmd+Ctrl+='],
      ['separator', null],
      ['Move Divider Up', 'Cmd+Ctrl+Up'],
      ['Move Divider Down', 'Cmd+Ctrl+Down'],
      ['Move Divider Left', 'Cmd+Ctrl+Left'],
      ['Move Divider Right', 'Cmd+Ctrl+Right'],
    ])
    click(zoom)
    click(select[2])
    click(resize[0])
    click(resize[5])
    expect(calls).toEqual([
      'toggle-split-zoom',
      'select-split-left',
      'equalize-splits',
      'move-divider-right',
    ])
  })

  it('hides or shows the sidebar from the View menu, with Cmd+B', () => {
    for (const [sidebarOpen, label] of [
      [true, 'Hide Sidebar'],
      [false, 'Show Sidebar'],
    ] as const) {
      const { template, calls } = setup({ sidebarOpen })
      const view = submenu(template.find((item) => item.label === 'View'))
      const item = view.find((entry) => entry.accelerator === 'CmdOrCtrl+B')
      expect(item?.label).toBe(label)
      expect(view.filter((entry) => /sidebar/i.test(entry.label ?? ''))).toEqual([item])
      expect(view.at(-1)?.role).toBe('togglefullscreen')
      click(item)
      expect(calls).toEqual(['toggleSidebar'])
    }
  })

  it('hides or shows the file panel from the View menu, with Cmd+Shift+E', () => {
    for (const [filePanelOpen, label] of [
      [true, 'Hide Files'],
      [false, 'Show Files'],
    ] as const) {
      const { template, calls } = setup({ filePanelOpen })
      const view = submenu(template.find((item) => item.label === 'View'))
      const item = view.find((entry) => entry.accelerator === 'CmdOrCtrl+Shift+E')
      expect(item?.label).toBe(label)
      click(item)
      expect(calls).toEqual(['toggleFilePanel'])
    }
  })

  it('shows a session as a chat, or its terminal again, from the View menu, with Cmd+Shift+J', () => {
    const { template, calls } = setup()
    const view = submenu(template.find((item) => item.label === 'View'))
    const item = view.find((entry) => entry.accelerator === 'CmdOrCtrl+Shift+J')
    expect(item?.label).toBe('Toggle Chat')
    click(item)
    expect(calls).toEqual(['toggleChat'])
  })

  it('has no Agents menu on any platform', () => {
    const { template } = setup()
    expect(template.map((item) => item.label ?? item.role)).not.toContain('Agents')
    const labels: string[] = []
    const visit = (items: MenuItemConstructorOptions[]) => {
      for (const item of items) {
        if (item.label) labels.push(item.label)
        if (Array.isArray(item.submenu)) visit(item.submenu)
      }
    }
    visit(template)
    expect(labels.filter((label) => /permission|bypass|read only/i.test(label))).toEqual([])
  })

  it('has no menu items for Cmd+1 to Cmd+9', () => {
    const { template } = setup()
    const accelerators: string[] = []
    const visit = (items: MenuItemConstructorOptions[]) => {
      for (const item of items) {
        if (item.accelerator) accelerators.push(String(item.accelerator))
        if (Array.isArray(item.submenu)) visit(item.submenu)
      }
    }
    visit(template)
    expect(accelerators.filter((accelerator) => /\+[1-9]$/.test(accelerator))).toEqual([])
  })

  it.each([
    ['darwin', 'Cmd+Alt+Q'],
    ['win32', undefined],
    ['linux', undefined],
  ] as const)(
    'includes End All Sessions and Quit in the app menu when wired, on %s',
    (platform, accelerator) => {
      const calls: string[] = []
      const template = appMenuTemplate(
        {
          includeDeveloperItems: false,
          showAbout: () => {},
          showSettings: () => {},
          addProject: () => {},
          newTab: () => {},
          closeSession: () => {},
          selectNextSession: () => {},
          selectPreviousSession: () => {},
          goBack: () => {},
          goForward: () => {},
          splitCommand: () => {},
          sidebarOpen: true,
          toggleSidebar: () => {},
          filePanelOpen: false,
          toggleFilePanel: () => {},
          toggleChat: () => {},
          quitAndEndSessions: () => calls.push('quitAndEndSessions'),
        },
        platform,
      )
      const app = submenu(template[0])
      const item = app.find((entry) => entry.label === 'End All Sessions and Quit')
      expect(item?.accelerator).toBe(accelerator)
      click(item)
      expect(calls).toEqual(['quitAndEndSessions'])
    },
  )
})

describe('databaseErrorMenuTemplate', () => {
  it('offers only the app menu, editing and the window, with nothing about projects, sessions or settings', () => {
    for (const platform of ['darwin', 'win32'] as const) {
      const template = databaseErrorMenuTemplate(platform)
      expect(template.map((item) => item.role)).toEqual(['appMenu', 'editMenu', 'windowMenu'])
      // Every item is one macOS or Electron carries out.
      expect(leaves(template).filter((item) => item.click !== undefined)).toEqual([])
    }
  })

  it('opens the panel of macOS for About Hoot', () => {
    const [app] = databaseErrorMenuTemplate('darwin')
    expect(submenu(app)[0]).toEqual({ role: 'about', label: 'About Hoot' })
  })
})

describe('in another language', () => {
  afterEach(() => setLanguage('en'))

  it('has every item in it', async () => {
    await setLanguage('zh-CN')
    // Only macOS shows the menu bar.
    const { template } = setup({ platform: 'darwin' })
    expect(template.map((item) => item.label ?? item.role)).toEqual([
      // macOS shows the name of the app.
      'appMenu',
      '文件',
      '编辑',
      '显示',
      '窗口',
    ])
    for (const items of [template, databaseErrorMenuTemplate('darwin')]) {
      const labels = leaves(items).map((item) => item.label ?? `${item.role} has no label`)
      expect(labels.filter((label) => !/[\u4e00-\u9fff]/.test(label))).toEqual([])
    }
  })
})
