import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PanelFolder, ReadFileResult } from '../../shared/files'
import type { Project } from '../../shared/ipc'
import { OWN_PROVIDER_IDS, type Agent, type Provider } from '../../shared/providers'
import { getCodingTool } from '../../shared/tools'

const { api } = vi.hoisted(() => {
  const storage = new Map<string, string>()
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('HTMLElement', EventTarget)
  vi.stubGlobal('customElements', { get: () => undefined, define: () => {} })
  vi.stubGlobal(
    'document',
    Object.assign(new EventTarget(), {
      activeElement: null,
      body: null,
      querySelector: () => null,
    }),
  )
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
    clear: () => storage.clear(),
  })
  return {
    api: {
      platform: 'darwin',
      testHooks: false,
      readFile: vi
        .fn<(folder: PanelFolder, path: string) => Promise<ReadFileResult>>()
        .mockResolvedValue({
          kind: 'text',
          content: 'hello',
          version: { mtimeMs: 1, size: 5 },
          bom: false,
        }),
      writeFile: vi.fn<() => Promise<unknown>>(),
      watchFiles: vi.fn<() => void>(),
      onFilesChanged: vi.fn<() => void>(),
      setFilePanelOpen: vi.fn<(open: boolean) => void>(),
      setFileTreeWidth: vi.fn<(width: number) => void>(),
      setSidebarProject: vi.fn<(root: string) => void>(),
      setSessionTabs: vi.fn<(tabs: string[]) => void>(),
      noteSessionUnread: vi.fn<() => void>(),
      closeSession: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
      getFontSettings: vi.fn<() => Promise<unknown>>().mockResolvedValue({}),
      onFontSettingsChanged: vi.fn<() => void>(),
      orderAgents: vi.fn<(ids: string[]) => void>(),
      removeProvider: vi.fn<(id: string) => void>(),
    },
  }
})

vi.mock('../lib/api', () => ({ api }))
vi.mock('../lib/toast', () => ({
  toast: {
    error: vi.fn<() => void>(),
    warning: vi.fn<() => void>(),
    info: vi.fn<() => void>(),
    dismiss: vi.fn<() => void>(),
  },
}))
vi.mock('../files/folder-tree', () => ({
  FolderTree: class {
    isNamingNewEntry = false
    expandedFolders = () => ['']
    refresh = () => {}
    refreshExpanded = () => {}
    follow = async () => {}
  },
}))
vi.mock('../terminal/session-terminal', () => ({
  createSessionTerminal: () => ({
    terminal: {
      cols: 80,
      rows: 24,
      element: null,
      textarea: null,
      onData: () => {},
      onBinary: () => {},
      onTitleChange: () => {},
      dispose: () => {},
      blur: () => {},
      write: (_data: string, cb?: () => void) => cb?.(),
      resize: () => {},
      reset: () => {},
      clearTextureAtlas: () => {},
    },
    fit: { proposeDimensions: () => undefined },
    programStatus: {
      agentRested: () => {},
      foregroundChanged: () => {},
      takeOver: () => {},
    },
    parsingOutput: () => false,
  }),
  setTerminalColorScheme: () => {},
  setTerminalFont: () => {},
  setTerminalInputEnabled: () => {},
  systemColorScheme: () => 'light',
}))
vi.mock('./chat-view-store', () => ({
  chatField: () => null,
  forgetChat: () => {},
  toggleChat: () => {},
  watchTerminal: () => {},
}))
vi.mock('./remote-store', () => ({
  useRemoteStore: { getState: () => ({ remote: null }), subscribe: () => () => {} },
}))
vi.mock('./work-queue-store', () => ({ startWorkQueue: async () => {} }))

import {
  layoutIn,
  mainColumns,
  rightSideOf,
  shownTree,
  useAppStore,
  type UiSession,
} from './app-store'
import { useBrowserStore } from './browser-store'
import { useFilesStore } from './files-store'
import { emptyHistory } from './page-history'
import { layoutTabs, shownTab, tabTarget } from './pane-layout'
import { useRightSideStore } from './right-side-store'
import { shownSides } from './row-sides'

const projectA: Project = {
  id: 1,
  name: 'Alpha',
  root: '/work/alpha',
  icon: null,
}
const projectB: Project = {
  id: 2,
  name: 'Beta',
  root: '/work/beta',
  icon: null,
}
const folderA: PanelFolder = { projectRoot: projectA.root, worktreePath: null }
const worktreeA: PanelFolder = { projectRoot: projectA.root, worktreePath: '/work/alpha-wt' }

function agentSession(id: string, folder: PanelFolder): UiSession {
  return {
    id,
    projectRoot: folder.projectRoot,
    worktreePath: folder.worktreePath,
    savedSessionId: null,
    toolId: 'claude',
    agentId: null,
    providerId: null,
    issueId: null,
    status: 'running',
    exit: null,
    title: '',
    program: null,
    workingSince: null,
    attention: null,
    turns: [],
    failure: null,
    programStatus: null,
    unread: false,
    stateSince: 1,
    firstMessagePending: false,
    offline: false,
    customName: null,
    createdAt: 1,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  useFilesStore.setState({
    layout: { open: true, treeWidth: 250 },
    shown: null,
    folders: {},
    discarding: null,
    deleting: null,
    renaming: null,
  })
  useBrowserStore.setState({ tabs: [] })
  useRightSideStore.setState({ mainWidth: 0, room: { width: 0, height: 0 } })
  useAppStore.setState({
    opened: true,
    projects: [projectA, projectB],
    worktrees: {
      [projectA.root]: [
        {
          path: worktreeA.worktreePath!,
          name: 'wt',
          displayName: 'wt',
          branch: 'feat/wt',
          issueId: null,
          createdAt: 1,
          innerMembers: [],
          locked: false,
          lockReason: null,
          missing: false,
          deleting: false,
        },
      ],
    },
    knownWorktrees: {},
    projectFolders: {},
    sessions: [],
    savedSessions: [],
    layouts: {},
    rowSides: {},
    columns: 4,
    sidebarOpen: true,
    floating: null,
    currentPage: null,
    history: emptyHistory,
    sidebarProject: projectA.root,
  })
})

/** Whether the file tree is on screen. */
const fileTreeShown = (state: ReturnType<typeof useAppStore.getState>) => shownTree(state) !== null

describe('default right side and file tree following files', () => {
  it('starts a folder row with a single new tab on the right and hides the file tree', () => {
    useAppStore.getState().showStart(folderA)
    const state = useAppStore.getState()
    const layout = layoutIn(state, projectA.root)
    expect(state.currentPage).toEqual({ kind: 'start', folder: folderA })
    expect(layout).not.toBeNull()
    const tabs = layoutTabs(layout!)
    expect(tabs).toHaveLength(1)
    expect(tabTarget(tabs[0]!).kind).toBe('new-tab')
    expect(fileTreeShown(state)).toBe(false)
  })

  it('shows the file tree when a file tab opens, hides it on non-file tabs, and remembers toggles', () => {
    const app = useAppStore.getState()
    app.showStart(folderA)

    // Opening a file replaces the default new tab and shows the file tree by default.
    app.openFile(folderA, 'README.md', { focus: true })
    let state = useAppStore.getState()
    const fileOnly = layoutTabs(layoutIn(state, projectA.root)!)
    expect(fileOnly).toHaveLength(1)
    expect(tabTarget(fileOnly[0]!).kind).toBe('file')
    expect(fileTreeShown(state)).toBe(true)

    // Switching to a new tab hides the file tree without losing the user's open preference.
    app.openNewTab(folderA)
    state = useAppStore.getState()
    expect(fileTreeShown(state)).toBe(false)
    expect(useFilesStore.getState().layout.open).toBe(true)

    // Toggling the file tree on a non-file tab does nothing.
    app.toggleFileTree()
    expect(fileTreeShown(useAppStore.getState())).toBe(false)
    expect(useFilesStore.getState().layout.open).toBe(true)
    expect(api.setFilePanelOpen).not.toHaveBeenCalled()

    // Switching back to the file tab shows the file tree again.
    app.selectTab(projectA.root, fileOnly[0]!)
    expect(fileTreeShown(useAppStore.getState())).toBe(true)

    // Manually hiding the file tree is remembered across tab switches.
    app.toggleFileTree()
    expect(useFilesStore.getState().layout.open).toBe(false)
    expect(fileTreeShown(useAppStore.getState())).toBe(false)
    expect(api.setFilePanelOpen).toHaveBeenCalledWith(false)

    app.openBrowser(folderA, 'https://example.com', { focus: true })
    expect(fileTreeShown(useAppStore.getState())).toBe(false)

    app.selectTab(projectA.root, fileOnly[0]!)
    expect(fileTreeShown(useAppStore.getState())).toBe(false)

    // Toggling it back open shows it again.
    app.toggleFileTree()
    expect(useFilesStore.getState().layout.open).toBe(true)
    expect(fileTreeShown(useAppStore.getState())).toBe(true)

    // Showing a project page hides the file tree; returning to the file brings it back.
    app.showTasks()
    expect(fileTreeShown(useAppStore.getState())).toBe(false)
    app.selectTab(projectA.root, fileOnly[0]!)
    expect(fileTreeShown(useAppStore.getState())).toBe(true)
  })

  it('collapses both the right side and the file tree when closing the last file tab', async () => {
    const app = useAppStore.getState()
    app.showStart(folderA)
    app.openFile(folderA, 'README.md', { focus: true })
    expect(fileTreeShown(useAppStore.getState())).toBe(true)

    const fileTab = shownTab(layoutIn(useAppStore.getState(), projectA.root)!)!
    app.closeTab(projectA.root, fileTab)
    await vi.waitFor(() => {
      expect(layoutIn(useAppStore.getState(), projectA.root)).toBeNull()
    })
    expect(fileTreeShown(useAppStore.getState())).toBe(false)
    expect(useAppStore.getState().currentPage).toEqual({ kind: 'start', folder: folderA })
  })

  it('hides the right side when the last tab closes and stays collapsed until reopened', () => {
    const app = useAppStore.getState()
    app.showStart(folderA)
    const defaultTab = shownTab(layoutIn(useAppStore.getState(), projectA.root)!)!

    app.closeTab(projectA.root, defaultTab)
    expect(layoutIn(useAppStore.getState(), projectA.root)).toBeNull()

    // Returning to the row does not spawn another default new tab.
    app.showSidebarProject(projectB.root)
    app.showSidebarProject(projectA.root)
    expect(layoutIn(useAppStore.getState(), projectA.root)).toBeNull()

    // Toggling the right side back open creates one fresh new tab.
    app.toggleRightSide()
    const reopened = layoutTabs(layoutIn(useAppStore.getState(), projectA.root)!)
    expect(reopened).toHaveLength(1)
    expect(tabTarget(reopened[0]!).kind).toBe('new-tab')
  })

  it('reuses a hidden single default new tab instead of stacking a second one on Cmd+T', () => {
    const app = useAppStore.getState()
    app.showStart(folderA)
    app.toggleRightSide()
    expect(useAppStore.getState().rowSides[projectA.root]?.closed).toBe(true)

    app.openNewTab(folderA)
    const tabs = layoutTabs(layoutIn(useAppStore.getState(), projectA.root)!)
    expect(tabs).toHaveLength(1)
    expect(tabTarget(tabs[0]!).kind).toBe('new-tab')
    expect(useAppStore.getState().rowSides[projectA.root]?.closed).toBe(false)
  })

  it('leaves an empty worktree when its only session closes and only the default new tab is open', async () => {
    const mainSession = agentSession('s-main', folderA)
    const wtSession = agentSession('s-wt', worktreeA)
    useAppStore.setState({ sessions: [mainSession, wtSession] })

    const app = useAppStore.getState()
    app.selectSession(mainSession.id)
    app.selectSession(wtSession.id)
    expect(layoutTabs(layoutIn(useAppStore.getState(), worktreeA.worktreePath!)!)).toHaveLength(1)

    await app.closeSession(wtSession.id)
    expect(useAppStore.getState().currentPage).toEqual({
      kind: 'session',
      sessionId: mainSession.id,
    })
  })

  it('stays in a worktree when its only session closes if a real tab is open on the right', async () => {
    const mainSession = agentSession('s-main', folderA)
    const wtSession = agentSession('s-wt', worktreeA)
    useAppStore.setState({ sessions: [mainSession, wtSession] })

    const app = useAppStore.getState()
    app.selectSession(mainSession.id)
    app.selectSession(wtSession.id)
    app.openFile(worktreeA, 'notes.md', { focus: false })
    app.selectSession(wtSession.id)

    await app.closeSession(wtSession.id)
    expect(useAppStore.getState().currentPage).toEqual({ kind: 'start', folder: worktreeA })
  })

  it('replaces the default new tab when a session opens a web page beside itself', () => {
    const session = agentSession('s-1', folderA)
    useAppStore.setState({ sessions: [session] })
    const app = useAppStore.getState()
    app.selectSession(session.id)

    const result = app.openBesideSession(session.id, 'http://localhost:3000')
    expect(result?.opened).toBe(true)
    const state = useAppStore.getState()
    // Focus stays on the left session while the right side shows the opened page.
    expect(state.currentPage).toEqual({ kind: 'session', sessionId: session.id })
    const tabs = layoutTabs(layoutIn(state, projectA.root)!)
    expect(tabs).toHaveLength(1)
    expect(tabTarget(tabs[0]!).kind).toBe('browser')
  })

  it('toggles a floating file tree in a narrow window only while a file tab is shown', () => {
    useAppStore.setState({ columns: 3 })
    useRightSideStore.setState({ mainWidth: 900, room: { width: 360, height: 800 } })
    const app = useAppStore.getState()
    app.showStart(folderA)

    app.toggleFileTree()
    expect(useAppStore.getState().floating).toBeNull()
    expect(fileTreeShown(useAppStore.getState())).toBe(false)

    app.openFile(folderA, 'README.md', { focus: true })
    expect(fileTreeShown(useAppStore.getState())).toBe(false)

    app.toggleFileTree()
    expect(useAppStore.getState().floating).toBe('files')
    expect(shownTree(useAppStore.getState())?.docked).toBe(false)

    app.toggleFileTree()
    expect(useAppStore.getState().floating).toBeNull()
    expect(fileTreeShown(useAppStore.getState())).toBe(false)
  })
})

/** The state of the app as it is now. */
const app = () => useAppStore.getState()

/** The layout of the row of `folderA`. */
const layoutA = () => layoutIn(app(), projectA.root)!

/** The files open in a pane of that row, by their paths. */
const filesIn = (paneId: string) =>
  layoutA().panes[paneId]!.tabs.flatMap((tab) => {
    const target = tabTarget(tab)
    return target.kind === 'file' ? [target.path] : []
  })

describe('the pane of the file tree', () => {
  let top = ''
  let bottom = ''

  // A file at the top and one below it, where the user is.
  beforeEach(() => {
    app().showStart(folderA)
    app().openFile(folderA, 'top.ts', { focus: true })
    top = layoutA().recent[0]!
    app().splitFocusedPane('bottom')
    app().openFile(folderA, 'bottom.ts', { focus: true })
    bottom = layoutA().recent[0]!
  })

  it('stays as another pane shows a file, until the button there brings the tree over', () => {
    expect([filesIn(top), filesIn(bottom)]).toEqual([['top.ts'], ['bottom.ts']])
    expect(shownTree(app())).toEqual({ paneId: top, docked: true })
    app().toggleFileTree(bottom)
    expect(shownTree(app())).toEqual({ paneId: bottom, docked: true })
    app().toggleFileTree(bottom)
    expect(shownTree(app())).toBeNull()
    expect(useFilesStore.getState().layout.open).toBe(false)
    app().toggleFileTree(top)
    expect(shownTree(app())?.paneId).toBe(top)
  })

  it('is the focused one as the tree is shown without its button', () => {
    app().toggleFileTree()
    expect(shownTree(app())).toBeNull()
    app().toggleFileTree()
    expect(shownTree(app())?.paneId).toBe(bottom)
  })

  it('takes the files picked in the tree, but for those open in another', () => {
    app().openFile(folderA, 'picked.ts', { focus: false, fromTree: true })
    expect(filesIn(top)).toEqual(['top.ts', 'picked.ts'])
    app().openFile(folderA, 'bottom.ts', { focus: false, fromTree: true })
    expect([filesIn(top), filesIn(bottom)]).toEqual([['top.ts', 'picked.ts'], ['bottom.ts']])
    app().openFile(folderA, 'typed.ts', { focus: false })
    expect(filesIn(bottom)).toEqual(['bottom.ts', 'typed.ts'])
  })

  it('goes over to the other file as its own closes', () => {
    app().closeTab(projectA.root, layoutA().panes[top]!.active!)
    expect(shownTree(app())).toEqual({ paneId: bottom, docked: true })
  })
})

/** What is on screen of the row of `folderA`: `split` for both sides, or the one there, `full` in full view. */
const onScreen = () => {
  const right = rightSideOf(layoutIn(app(), projectA.root))
  const row = { folder: true, ...right }
  const {
    left,
    right: tabs,
    full,
  } = shownSides(app().rowSides[projectA.root], row, mainColumns(app()))
  return left && tabs ? 'split' : `${full ? 'full ' : ''}${left ? 'left' : 'right'}`
}

describe('full view', () => {
  const session = agentSession('s-1', folderA)
  const sessionPage = { kind: 'session', sessionId: session.id }

  beforeEach(() => {
    useAppStore.setState({ sessions: [session] })
    app().selectSession(session.id)
    app().openFile(folderA, 'README.md', { focus: true })
    app().selectSession(session.id)
  })

  it('takes a user on the left to the tab shown, who stays there as it ends', () => {
    expect(onScreen()).toBe('split')
    app().setFullView(true)
    expect(onScreen()).toBe('full right')
    expect(app().currentPage?.kind).toBe('file')

    app().setFullView(false)
    expect(onScreen()).toBe('split')
    expect(app().currentPage?.kind).toBe('file')
  })

  it('lasts while the user goes from tab to tab, and to another project and back', () => {
    app().setFullView(true)
    app().openNewTab(folderA)
    expect(onScreen()).toBe('full right')
    app().showSidebarProject(projectB.root)
    app().showSidebarProject(projectA.root)
    expect(app().currentPage?.kind).toBe('new-tab')
    expect(onScreen()).toBe('full right')
  })

  it('lasts while the user goes to the session and back to a tab, whichever way', () => {
    app().setFullView(true)
    const toSession = [
      () => app().focusLeft(),
      () => app().selectSession(session.id),
      () => app().goBack(),
      () => app().runShortcut({ kind: 'focus-pane', direction: 'left' }),
      () => app().toggleRightSide(),
    ]
    const toTab = [
      () => app().selectTab(projectA.root, shownTab(layoutA())!),
      () => app().goBack(),
      () => app().goForward(),
      () => app().runShortcut({ kind: 'focus-pane', direction: 'right' }),
      () => app().openNewTab(folderA),
    ]
    for (const [index, go] of toSession.entries()) {
      go()
      expect(app().currentPage).toEqual(sessionPage)
      expect(onScreen()).toBe('full left')
      toTab[index]!()
      expect(app().currentPage).not.toEqual(sessionPage)
      expect(onScreen()).toBe('full right')
    }
  })

  it('leaves the user with the session as it ends there', () => {
    app().setFullView(true)
    app().focusLeft()
    app().setFullView(false)
    expect(onScreen()).toBe('split')
    expect(app().currentPage).toEqual(sessionPage)

    app().setFullView(true)
    app().focusLeft()
    app().runShortcut({ kind: 'zoom-pane' })
    expect(onScreen()).toBe('split')
    expect(app().currentPage).toEqual(sessionPage)
  })

  it('shows the session of the row, or the page one is started from, after another project', () => {
    app().setFullView(true)
    app().focusLeft()
    app().showSidebarProject(projectB.root)
    app().showSidebarProject(projectA.root)
    expect(app().currentPage).toEqual(sessionPage)
    expect(onScreen()).toBe('full left')
    app().showStart(folderA)
    expect(onScreen()).toBe('full left')
  })

  it('ends as the last tab closes, also beside the session', async () => {
    for (const go of [() => {}, () => app().focusLeft()]) {
      app().setFullView(true)
      go()
      for (const tab of layoutTabs(layoutA())) app().closeTab(projectA.root, tab)
      await vi.waitFor(() => expect(layoutIn(app(), projectA.root)).toBeNull())
      expect(app().currentPage).toEqual(sessionPage)
      expect(onScreen()).toBe('left')
      app().openNewTab(folderA)
      expect(onScreen()).toBe('split')
    }
  })

  it('leaves the user where they are while the edge is held', () => {
    app().setFullView(true, true)
    expect(onScreen()).toBe('full right')
    expect(app().currentPage).toEqual(sessionPage)
    app().setFullView(false, true)
    expect(onScreen()).toBe('split')
    expect(app().currentPage).toEqual(sessionPage)
  })

  it('takes them to the tab shown once the edge is let go of', () => {
    app().setFullView(true, true)
    app().setFullView(true)
    expect(onScreen()).toBe('full right')
    expect(app().currentPage?.kind).toBe('file')
  })

  it('ends the zoom of a pane too', () => {
    app().setFullView(true)
    app().splitFocusedPane('right')
    expect(onScreen()).toBe('full right')
    app().runShortcut({ kind: 'zoom-pane' })
    const { zoomed } = layoutA()
    expect(zoomed).not.toBeNull()
    expect(onScreen()).toBe('full right')

    // The pane stays zoomed while the user is with the session.
    app().focusLeft()
    expect(onScreen()).toBe('full left')
    app().selectTab(projectA.root, shownTab(layoutA())!)
    expect(layoutA().zoomed).toBe(zoomed)

    app().setFullView(false)
    expect(layoutA().zoomed).toBeNull()
    expect(onScreen()).toBe('split')
  })

  it('is what zooming the only pane does', () => {
    app().focusPane(projectA.root, layoutIn(app(), projectA.root)!.recent[0]!)
    app().runShortcut({ kind: 'zoom-pane' })
    expect(onScreen()).toBe('full right')
    expect(layoutIn(app(), projectA.root)?.zoomed).toBeNull()
    app().runShortcut({ kind: 'zoom-pane' })
    expect(onScreen()).toBe('split')
  })

  it('keeps the width that the panes had beside the left side', () => {
    const width = { getBoundingClientRect: () => ({ width: 500 }) }
    const query = vi.spyOn(document, 'querySelector').mockReturnValue(width as Element)
    useRightSideStore.setState({ share: 0.5 })
    app().setFullView(true)
    app().runShortcut({ kind: 'move-divider', direction: 'left' })
    expect(useRightSideStore.getState().share).toBe(0.5)
    app().setFullView(false)
    app().runShortcut({ kind: 'move-divider', direction: 'left' })
    expect(useRightSideStore.getState().share).not.toBe(0.5)
    query.mockRestore()
  })
})

/** The page of the settings an agent is set up on, with Claude Code there in `version`, or for `null` not installed. */
const pageToSetUp = (version: string | null) => {
  const claude = { id: 'claude' as const, available: version !== null, path: null, version }
  useAppStore.setState({
    settingsOpen: false,
    tools: { detecting: false, tools: [claude], error: null },
  })
  app().showAgentSetup()
  return app().settingsOpen ? app().settingsSection : null
}

describe('settings dialog', () => {
  const session = agentSession('s1', folderA)

  beforeEach(() => {
    useAppStore.setState({
      projects: [projectA],
      sessions: [session],
      layouts: {},
      rowSides: {},
      columns: 4,
      sidebarOpen: true,
      floating: null,
      settingsOpen: false,
      settingsSection: null,
      currentPage: { kind: 'session', sessionId: session.id },
      history: { entries: [{ kind: 'session', sessionId: session.id }], index: 0 },
    })
  })

  it('opens over the current page without modifying navigation history', () => {
    const beforeHistory = app().history
    const beforePage = app().currentPage

    app().showSettings('agents')
    expect(app().settingsOpen).toBe(true)
    expect(app().settingsSection).toBe('agents')
    expect(app().currentPage).toEqual(beforePage)
    expect(app().history).toEqual(beforeHistory)

    app().selectSettingsSection('providers')
    expect(app().settingsSection).toBe('providers')

    app().leaveSettings()
    expect(app().settingsOpen).toBe(false)
    // Section stays until reopened so the exit animation does not jump.
    expect(app().settingsSection).toBe('providers')
    expect(app().currentPage).toEqual(beforePage)
    expect(app().history).toEqual(beforeHistory)

    // Opening without a section starts at the first page again.
    app().showSettings()
    expect(app().settingsOpen).toBe(true)
    expect(app().settingsSection).toBeNull()
  })

  it('opens on the agents to set one up, and on the harnesses while none can be used', () => {
    expect(pageToSetUp(null)).toBe('harnesses')
    expect(pageToSetUp('0.0.1')).toBe('harnesses')
    expect(pageToSetUp(getCodingTool('claude').minimumVersion)).toBe('agents')
  })

  it('dismisses floating panels when opened and ignores workspace shortcuts while open', () => {
    useAppStore.setState({ floating: 'sidebar', columns: 1 })
    app().showSettings()
    expect(app().settingsOpen).toBe(true)
    expect(app().floating).toBeNull()

    useAppStore.setState({ columns: 4, sidebarOpen: true })
    app().setSidebarOpen(false)
    expect(app().sidebarOpen).toBe(true)

    app().runShortcut({ kind: 'new-tab' })
    expect(layoutIn(app(), projectA.root)).toBeNull()
  })
})

/** An agent of Claude Code's own account. */
const madeAgent = (id: string): Agent => ({
  id,
  harness: 'claude',
  providerId: OWN_PROVIDER_IDS.claude,
  name: null,
  enabled: true,
  model: null,
  effort: null,
  extraArgs: [],
  modelMap: {},
  createdAt: 1,
})
const agentOrder = () => useAppStore.getState().providers?.agents.map(({ id }) => id)

describe('a provider deleted', () => {
  it('goes at once, and leaves the agents on it', () => {
    const { removeProvider } = useAppStore.getState()
    const kimi: Provider = {
      id: 'p-kimi',
      name: 'Kimi',
      presetId: 'kimi',
      planId: null,
      apiKey: 'sk-kimi',
      keyHeader: 'bearer',
      urls: {},
      models: ['kimi-k3'],
      cloud: null,
      own: null,
    }
    const relay = { ...kimi, id: 'p-relay', name: 'Relay' }
    const agents = [{ ...madeAgent('a'), providerId: kimi.id }, madeAgent('b')]
    useAppStore.setState({ providers: { providers: [kimi, relay], agents } })
    api.removeProvider.mockClear()
    removeProvider(kimi.id)
    expect(useAppStore.getState().providers).toEqual({ providers: [relay], agents })
    expect(api.removeProvider.mock.calls).toEqual([[kimi.id]])
    useAppStore.setState({ providers: null })
    removeProvider(relay.id)
    expect(useAppStore.getState().providers).toBeNull()
  })
})

describe('the order of the agents', () => {
  it('changes at once as one is moved to the place of another, and is kept', () => {
    const { moveAgent } = useAppStore.getState()
    const agents = ['a', 'b', 'c', 'd'].map(madeAgent)
    useAppStore.setState({ providers: { providers: [], agents } })
    api.orderAgents.mockClear()
    moveAgent('a', 'c')
    expect(agentOrder()).toEqual(['b', 'c', 'a', 'd'])
    moveAgent('d', 'b')
    expect(agentOrder()).toEqual(['d', 'b', 'c', 'a'])
    expect(api.orderAgents.mock.calls).toEqual([[['b', 'c', 'a', 'd']], [['d', 'b', 'c', 'a']]])
    // Put back where it was, or moved while another was deleted.
    moveAgent('c', 'c')
    moveAgent('gone', 'c')
    moveAgent('c', 'gone')
    expect(api.orderAgents).toHaveBeenCalledTimes(2)
    useAppStore.setState({ providers: null })
    moveAgent('a', 'c')
    expect(api.orderAgents).toHaveBeenCalledTimes(2)
  })
})
