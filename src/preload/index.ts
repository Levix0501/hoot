import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import { droppedPathQuotingFor } from '../shared/dropped-path-quoting'
import { IpcChannel, type HootApi } from '../shared/ipc'
import { managesAgents } from '../shared/managed-agents'
import { primaryModifierFor } from '../shared/shortcuts'
import { windowControlsFromArguments } from '../shared/window-controls'
import { windowsPtyFor } from '../shared/windows-pty'

function subscribe<Args extends unknown[]>(
  channel: string,
  listener: (...args: Args) => void,
): () => void {
  const handler = (_event: IpcRendererEvent, ...args: unknown[]) => listener(...(args as Args))
  ipcRenderer.on(channel, handler)
  return () => {
    ipcRenderer.removeListener(channel, handler)
  }
}

const api: HootApi = {
  testHooks: process.argv.includes('--hoot-test-hooks'),
  platform: process.platform,
  windowControls: windowControlsFromArguments(process.argv),
  windowsClipboardKeys: process.platform === 'win32',
  primaryModifier: primaryModifierFor(process.platform),
  manageAgents: managesAgents(process.platform),
  windowsPty: windowsPtyFor(process.platform, process.getSystemVersion()),
  droppedPathQuoting: droppedPathQuotingFor(process.platform),
  pathForFile: (file) => webUtils.getPathForFile(file),
  getStartupState: () => ipcRenderer.invoke(IpcChannel.getStartupState),
  getAppInfo: () => ipcRenderer.invoke(IpcChannel.getAppInfo),
  revealDatabase: () => ipcRenderer.send(IpcChannel.revealDatabase),
  quit: () => ipcRenderer.send(IpcChannel.quit),
  listProjects: () => ipcRenderer.invoke(IpcChannel.listProjects),
  chooseProjectFolder: () => ipcRenderer.invoke(IpcChannel.chooseProjectFolder),
  chooseCloneParent: () => ipcRenderer.invoke(IpcChannel.chooseCloneParent),
  cloneFolder: (address, parent) => ipcRenderer.invoke(IpcChannel.cloneFolder, address, parent),
  createProject: (request) => ipcRenderer.invoke(IpcChannel.createProject, request),
  cancelCreateProject: () => ipcRenderer.send(IpcChannel.cancelCreateProject),
  onCloneProgress: (listener) => subscribe(IpcChannel.cloneProgress, listener),
  editProject: (root, name, icon) => ipcRenderer.send(IpcChannel.editProject, root, name, icon),
  removeProject: (root) => ipcRenderer.invoke(IpcChannel.removeProject, root),
  reorderProjects: (ids) => ipcRenderer.send(IpcChannel.reorderProjects, ids),
  onProjectsChanged: (listener) => subscribe(IpcChannel.projectsChanged, listener),
  onAddProjectRequested: (listener) => subscribe(IpcChannel.addProjectRequested, listener),
  isGitInstalled: () => ipcRenderer.invoke(IpcChannel.isGitInstalled),
  installGit: () => ipcRenderer.send(IpcChannel.installGit),
  getTools: () => ipcRenderer.invoke(IpcChannel.getTools),
  onToolsChanged: (listener) => subscribe(IpcChannel.toolsChanged, listener),
  getAgents: () => ipcRenderer.invoke(IpcChannel.getAgents),
  enterAgentsPage: () => ipcRenderer.send(IpcChannel.enterAgentsPage),
  detectAgents: () => ipcRenderer.send(IpcChannel.detectAgents),
  readAgentModels: (id) => ipcRenderer.send(IpcChannel.readAgentModels, id),
  onAgentsChanged: (listener) => subscribe(IpcChannel.agentsChanged, listener),
  installAgent: (id, route) => ipcRenderer.send(IpcChannel.installAgent, id, route),
  updateAgent: (id) => ipcRenderer.send(IpcChannel.updateAgent, id),
  updateAllAgents: () => ipcRenderer.send(IpcChannel.updateAllAgents),
  cancelAgentOperation: (id) => ipcRenderer.send(IpcChannel.cancelAgentOperation, id),
  setAgentFollow: (id, follow) => ipcRenderer.send(IpcChannel.setAgentFollow, id, follow),
  restoreAgent: (id) => ipcRenderer.send(IpcChannel.restoreAgent, id),
  uninstallAgent: (id, path) => ipcRenderer.send(IpcChannel.uninstallAgent, id, path),
  retryAgentOperation: (id) => ipcRenderer.send(IpcChannel.retryAgentOperation, id),
  getLaunchSettings: () => ipcRenderer.invoke(IpcChannel.getLaunchSettings),
  setYoloMode: (on) => ipcRenderer.send(IpcChannel.setYoloMode, on),
  onLaunchSettingsChanged: (listener) => subscribe(IpcChannel.launchSettingsChanged, listener),
  getProviders: () => ipcRenderer.invoke(IpcChannel.getProviders),
  onProvidersChanged: (listener) => subscribe(IpcChannel.providersChanged, listener),
  getModelCatalogs: () => ipcRenderer.invoke(IpcChannel.getModelCatalogs),
  onModelCatalogsChanged: (listener) => subscribe(IpcChannel.modelCatalogsChanged, listener),
  addProvider: (provider) => ipcRenderer.invoke(IpcChannel.addProvider, provider),
  updateProvider: (id, change) => ipcRenderer.invoke(IpcChannel.updateProvider, id, change),
  removeProvider: (id) => ipcRenderer.send(IpcChannel.removeProvider, id),
  makeAgent: (agent) => ipcRenderer.invoke(IpcChannel.makeAgent, agent),
  changeAgent: (id, change) => ipcRenderer.send(IpcChannel.changeAgent, id, change),
  orderAgents: (ids) => ipcRenderer.send(IpcChannel.orderAgents, ids),
  deleteAgent: (id) => ipcRenderer.send(IpcChannel.deleteAgent, id),
  listSessions: () => ipcRenderer.invoke(IpcChannel.listSessions),
  getSessionSnapshot: (id) => ipcRenderer.invoke(IpcChannel.getSessionSnapshot, id),
  setSessionCustomName: (id, customName) =>
    ipcRenderer.send(IpcChannel.setSessionCustomName, id, customName),
  noteSessionUnread: (id, unread) => ipcRenderer.send(IpcChannel.noteSessionUnread, id, unread),
  startSession: (request) => ipcRenderer.invoke(IpcChannel.startSession, request),
  closeSession: (id) => ipcRenderer.invoke(IpcChannel.closeSession, id),
  writeSession: (id, data, binary = false) =>
    ipcRenderer.send(IpcChannel.writeSession, id, data, binary),
  resizeSession: (id, cols, rows) => ipcRenderer.send(IpcChannel.resizeSession, id, cols, rows),
  leaveSessionView: (id) => ipcRenderer.send(IpcChannel.leaveSessionView, id),
  onSessionResized: (listener) => subscribe(IpcChannel.sessionResized, listener),
  onSessionData: (listener) => subscribe(IpcChannel.sessionData, listener),
  onSessionUpdated: (listener) => subscribe(IpcChannel.sessionUpdated, listener),
  onSessionsRestored: (listener) => subscribe(IpcChannel.sessionsRestored, listener),
  onSessionsAdded: (listener) => subscribe(IpcChannel.sessionsAdded, listener),
  onSessionsReconnected: (listener) => subscribe(IpcChannel.sessionsReconnected, listener),
  onSessionClosed: (listener) => subscribe(IpcChannel.sessionClosed, listener),
  onSessionRenamed: (listener) => subscribe(IpcChannel.sessionRenamed, listener),
  onSessionHookEvent: (listener) => subscribe(IpcChannel.sessionHookEvent, listener),
  onSessionCommand: (listener) => subscribe(IpcChannel.sessionCommand, listener),
  getSessionHostStatus: () => ipcRenderer.invoke(IpcChannel.getSessionHostStatus),
  onSessionHostStatusChanged: (listener) =>
    subscribe(IpcChannel.sessionHostStatusChanged, listener),
  stopAllSessions: () => ipcRenderer.invoke(IpcChannel.stopAllSessions),
  restartSessionHost: () => ipcRenderer.invoke(IpcChannel.restartSessionHost),
  listSavedSessions: () => ipcRenderer.invoke(IpcChannel.listSavedSessions),
  createSavedSession: (projectRoot, worktreePath, agentId, options) =>
    options === undefined
      ? ipcRenderer.invoke(IpcChannel.createSavedSession, projectRoot, worktreePath, agentId)
      : ipcRenderer.invoke(
          IpcChannel.createSavedSession,
          projectRoot,
          worktreePath,
          agentId,
          options,
        ),
  renameSavedSession: (id, name) => ipcRenderer.send(IpcChannel.renameSavedSession, id, name),
  setSavedSessionTitle: (id, title) => ipcRenderer.send(IpcChannel.setSavedSessionTitle, id, title),
  deleteSavedSession: (id) => ipcRenderer.invoke(IpcChannel.deleteSavedSession, id),
  onSavedSessionsChanged: (listener) => subscribe(IpcChannel.savedSessionsChanged, listener),
  archiveSession: (id) => ipcRenderer.invoke(IpcChannel.archiveSession, id),
  unarchiveSession: (id) => ipcRenderer.invoke(IpcChannel.unarchiveSession, id),
  listArchivedSessions: () => ipcRenderer.invoke(IpcChannel.listArchivedSessions),
  onArchivedSessionsChanged: (listener) => subscribe(IpcChannel.archivedSessionsChanged, listener),
  getWindowState: () => ipcRenderer.invoke(IpcChannel.getWindowState),
  minimizeWindow: () => ipcRenderer.send(IpcChannel.minimizeWindow),
  toggleMaximizeWindow: () => ipcRenderer.send(IpcChannel.toggleMaximizeWindow),
  closeWindow: () => ipcRenderer.send(IpcChannel.closeWindow),
  onWindowMaximizedChanged: (listener) => subscribe(IpcChannel.windowMaximizedChanged, listener),
  setSidebarOpen: (open) => ipcRenderer.send(IpcChannel.setSidebarOpen, open),
  setSidebarWidth: (width) => ipcRenderer.send(IpcChannel.setSidebarWidth, width),
  setSidebarProject: (root) => ipcRenderer.send(IpcChannel.setSidebarProject, root),
  setSessionTabs: (keys) => ipcRenderer.send(IpcChannel.setSessionTabs, keys),
  onToggleSidebarRequested: (listener) => subscribe(IpcChannel.toggleSidebarRequested, listener),
  setFilePanelOpen: (open) => ipcRenderer.send(IpcChannel.setFilePanelOpen, open),
  tellShownPanels: (panels) => ipcRenderer.send(IpcChannel.panelsShown, panels),
  setFileTreeWidth: (width) => ipcRenderer.send(IpcChannel.setFileTreeWidth, width),
  onToggleFilePanelRequested: (listener) =>
    subscribe(IpcChannel.toggleFilePanelRequested, listener),
  onFullScreenChanged: (listener) => subscribe(IpcChannel.fullScreenChanged, listener),
  onWindowFocusChanged: (listener) => subscribe(IpcChannel.windowFocusChanged, listener),
  onShowSettingsRequested: (listener) => subscribe(IpcChannel.showSettingsRequested, listener),
  onShowAboutRequested: (listener) => subscribe(IpcChannel.showAboutRequested, listener),
  getAppearance: () => ipcRenderer.invoke(IpcChannel.getAppearance),
  setAppearance: (appearance) => ipcRenderer.send(IpcChannel.setAppearance, appearance),
  onAppearanceChanged: (listener) => subscribe(IpcChannel.appearanceChanged, listener),
  getLanguage: () => ipcRenderer.invoke(IpcChannel.getLanguage),
  setLanguage: (choice) => ipcRenderer.send(IpcChannel.setLanguage, choice),
  onLanguageChanged: (listener) => subscribe(IpcChannel.languageChanged, listener),
  getFonts: () => ipcRenderer.invoke(IpcChannel.getFonts),
  setFonts: (change) => ipcRenderer.send(IpcChannel.setFonts, change),
  onFontsChanged: (listener) => subscribe(IpcChannel.fontsChanged, listener),
  getBuiltins: () => ipcRenderer.invoke(IpcChannel.getBuiltins),
  setPrompt: (id, text) => ipcRenderer.send(IpcChannel.setPrompt, id, text),
  setSkill: (name, text) => ipcRenderer.send(IpcChannel.setSkill, name, text),
  setSkillInstalled: (name, installed) =>
    ipcRenderer.send(IpcChannel.setSkillInstalled, name, installed),
  listSkills: () => ipcRenderer.invoke(IpcChannel.listSkills),
  checkSkills: () => ipcRenderer.invoke(IpcChannel.checkSkills),
  readSkill: (skill) => ipcRenderer.invoke(IpcChannel.readSkill, skill),
  revealSkill: (skill) => ipcRenderer.send(IpcChannel.revealSkill, skill),
  findSkills: (source) => ipcRenderer.invoke(IpcChannel.findSkills, source),
  endSkillSearch: () => ipcRenderer.send(IpcChannel.endSkillSearch),
  installSkills: (names, place, claude) =>
    ipcRenderer.invoke(IpcChannel.installSkills, names, place, claude),
  setSkillFolder: (skill, folder, on) =>
    ipcRenderer.invoke(IpcChannel.setSkillFolder, skill, folder, on),
  updateSkills: (skills) => ipcRenderer.invoke(IpcChannel.updateSkills, skills),
  removeSkills: (skills) => ipcRenderer.invoke(IpcChannel.removeSkills, skills),
  onConfirmQuit: (listener) => subscribe(IpcChannel.confirmQuit, listener),
  respondToQuit: (confirmed) => ipcRenderer.send(IpcChannel.quitResponse, confirmed),
  getUpdateStatus: () => ipcRenderer.invoke(IpcChannel.getUpdateStatus),
  onUpdateStatusChanged: (listener) => subscribe(IpcChannel.updateStatusChanged, listener),
  checkForUpdates: () => ipcRenderer.send(IpcChannel.checkForUpdates),
  installUpdate: () => ipcRenderer.send(IpcChannel.installUpdate),
  setAutomaticUpdates: (on) => ipcRenderer.send(IpcChannel.setAutomaticUpdates, on),
  onUpdateFailed: (listener) => subscribe(IpcChannel.updateFailed, listener),
  getSystemMemory: () => ipcRenderer.invoke(IpcChannel.getSystemMemory),
  getInfoBarReport: (sessionId) => ipcRenderer.invoke(IpcChannel.getInfoBarReport, sessionId),
  listChatViews: () => ipcRenderer.invoke(IpcChannel.listChatViews),
  onChatViewEvents: (listener) => subscribe(IpcChannel.chatViewEvents, listener),
  openChatView: (sessionId, rows) => ipcRenderer.send(IpcChannel.openChatView, sessionId, rows),
  closeChatView: (sessionId) => ipcRenderer.send(IpcChannel.closeChatView, sessionId),
  getChatViewDraft: (sessionId) => ipcRenderer.invoke(IpcChannel.getChatViewDraft, sessionId),
  setChatViewDraft: (sessionId, text) =>
    ipcRenderer.invoke(IpcChannel.setChatViewDraft, sessionId, text),
  sendChatViewMessage: (sessionId, text, how) =>
    ipcRenderer.invoke(IpcChannel.sendChatViewMessage, sessionId, text, how),
  steerChatViewMessage: (sessionId, text) =>
    ipcRenderer.invoke(IpcChannel.steerChatViewMessage, sessionId, text),
  retractChatViewMessage: (sessionId, text) =>
    ipcRenderer.invoke(IpcChannel.retractChatViewMessage, sessionId, text),
  addChatViewPicture: (sessionId, type, bytes) =>
    ipcRenderer.invoke(IpcChannel.addChatViewPicture, sessionId, type, bytes),
  stopChatView: (sessionId) => ipcRenderer.invoke(IpcChannel.stopChatView, sessionId),
  rewindChatView: (sessionId, before) =>
    ipcRenderer.invoke(IpcChannel.rewindChatView, sessionId, before),
  answerChatView: (sessionId, askId, answer) =>
    ipcRenderer.send(IpcChannel.answerChatView, sessionId, askId, answer),
  editChatViewPlan: (sessionId, askId, plan) =>
    ipcRenderer.send(IpcChannel.editChatViewPlan, sessionId, askId, plan),
  listChatViewCommands: (sessionId) =>
    ipcRenderer.invoke(IpcChannel.listChatViewCommands, sessionId),
  changeChatViewSettings: (sessionId, change) =>
    ipcRenderer.invoke(IpcChannel.changeChatViewSettings, sessionId, change),
  getChatViewUsage: (sessionId) => ipcRenderer.invoke(IpcChannel.getChatViewUsage, sessionId),
  compactChatView: (sessionId) => ipcRenderer.invoke(IpcChannel.compactChatView, sessionId),
  readChatViewSubagent: (sessionId, request) =>
    ipcRenderer.invoke(IpcChannel.readChatViewSubagent, sessionId, request),
  translateThought: (sessionId, text) =>
    ipcRenderer.invoke(IpcChannel.translateThought, sessionId, text),
  listWorktrees: () => ipcRenderer.invoke(IpcChannel.listWorktrees),
  onWorktreesChanged: (listener) => subscribe(IpcChannel.worktreesChanged, listener),
  onWorktreesRemoved: (listener) => subscribe(IpcChannel.worktreesRemoved, listener),
  getNewWorktreeOptions: (projectRoot, from) =>
    ipcRenderer.invoke(IpcChannel.newWorktreeOptions, projectRoot, from),
  getWorktreeSubmodules: (projectRoot, participants) =>
    ipcRenderer.invoke(IpcChannel.worktreeSubmodules, projectRoot, participants),
  createWorktree: (request) => ipcRenderer.invoke(IpcChannel.createWorktree, request),
  createIssueWorktree: (projectRoot, issueId) =>
    ipcRenderer.invoke(IpcChannel.createIssueWorktree, projectRoot, issueId),
  readWorktrees: (projectRoot) => ipcRenderer.invoke(IpcChannel.readWorktrees, projectRoot),
  removeWorktree: (projectRoot, worktreePath) =>
    ipcRenderer.invoke(IpcChannel.removeWorktree, projectRoot, worktreePath),
  mergeWorktree: (projectRoot, worktreePath, agentId) =>
    ipcRenderer.invoke(IpcChannel.mergeWorktree, projectRoot, worktreePath, agentId),
  worktreeLosses: (projectRoot, worktreePath) =>
    ipcRenderer.invoke(IpcChannel.worktreeLosses, projectRoot, worktreePath),
  deleteWorktree: (projectRoot, worktreePath, discard) =>
    ipcRenderer.invoke(IpcChannel.deleteWorktree, projectRoot, worktreePath, discard),
  readWorktreeChanges: (projectRoot, worktreePath) =>
    ipcRenderer.invoke(IpcChannel.readWorktreeChanges, projectRoot, worktreePath),
  revealWorktree: (projectRoot, worktreePath) =>
    ipcRenderer.send(IpcChannel.revealWorktree, projectRoot, worktreePath),
  copyWorktreePath: (projectRoot, worktreePath) =>
    ipcRenderer.send(IpcChannel.copyWorktreePath, projectRoot, worktreePath),
  listProjectFolders: () => ipcRenderer.invoke(IpcChannel.listProjectFolders),
  onProjectFolderChanged: (listener) => subscribe(IpcChannel.projectFolderChanged, listener),
  revealProjectFolder: (projectRoot) =>
    ipcRenderer.send(IpcChannel.revealProjectFolder, projectRoot),
  copyProjectFolderPath: (projectRoot) =>
    ipcRenderer.send(IpcChannel.copyProjectFolderPath, projectRoot),
  listFolder: (folder, directory) =>
    ipcRenderer.invoke(IpcChannel.listFolder, folder.projectRoot, folder.worktreePath, directory),
  listFiles: (folder) =>
    ipcRenderer.invoke(IpcChannel.listFiles, folder.projectRoot, folder.worktreePath),
  findFile: (folder, text) =>
    ipcRenderer.invoke(IpcChannel.findFile, folder.projectRoot, folder.worktreePath, text),
  readFile: (folder, file) =>
    ipcRenderer.invoke(IpcChannel.readFile, folder.projectRoot, folder.worktreePath, file),
  writeFile: (folder, file, content, expected, bom) =>
    ipcRenderer.invoke(
      IpcChannel.writeFile,
      folder.projectRoot,
      folder.worktreePath,
      file,
      content,
      expected,
      bom,
    ),
  addFileNextTo: (folder, document, name, bytes, source) =>
    ipcRenderer.invoke(
      IpcChannel.addFile,
      folder.projectRoot,
      folder.worktreePath,
      document,
      name,
      bytes,
      source,
    ),
  watchFiles: (folder, entries) =>
    ipcRenderer.send(
      IpcChannel.watchFiles,
      folder?.projectRoot ?? null,
      folder?.worktreePath ?? null,
      entries,
    ),
  onFilesChanged: (listener) => subscribe(IpcChannel.filesChanged, listener),
  revealFile: (folder, entry) =>
    ipcRenderer.send(IpcChannel.revealFile, folder.projectRoot, folder.worktreePath, entry),
  copyFilePath: (folder, entry) =>
    ipcRenderer.send(IpcChannel.copyFilePath, folder.projectRoot, folder.worktreePath, entry),
  createEntry: (folder, entry) =>
    ipcRenderer.invoke(IpcChannel.createEntry, folder.projectRoot, folder.worktreePath, entry),
  renameEntry: (folder, from, to) =>
    ipcRenderer.invoke(IpcChannel.renameEntry, folder.projectRoot, folder.worktreePath, from, to),
  moveEntries: (folder, moves, earlier) =>
    ipcRenderer.invoke(
      IpcChannel.moveEntries,
      folder.projectRoot,
      folder.worktreePath,
      moves,
      earlier,
    ),
  trashEntries: (folder, entries) =>
    ipcRenderer.invoke(IpcChannel.trashEntries, folder.projectRoot, folder.worktreePath, entries),
  openFiles: (paths) => ipcRenderer.send(IpcChannel.openFiles, paths),
  openNamedFile: (folder, file) =>
    ipcRenderer.invoke(
      IpcChannel.openNamedFile,
      folder?.projectRoot ?? null,
      folder?.worktreePath ?? null,
      file,
    ),
  openNamedFileInApp: (file) => ipcRenderer.invoke(IpcChannel.openNamedFileInApp, file),
  revealNamedFile: (file) => ipcRenderer.send(IpcChannel.revealNamedFile, file),
  onFileOpenRequested: (listener) => subscribe(IpcChannel.fileOpenRequested, listener),
  takeFileOpenRequests: () => ipcRenderer.invoke(IpcChannel.takeFileOpenRequests),
  findMarkdownFile: (sessionId, text) =>
    ipcRenderer.invoke(IpcChannel.findMarkdownFile, sessionId, text),
  findNamedFiles: (sessionId, names) =>
    ipcRenderer.invoke(IpcChannel.findNamedFiles, sessionId, names),
  listIssues: () => ipcRenderer.invoke(IpcChannel.listIssues),
  createIssue: (issue) => ipcRenderer.invoke(IpcChannel.createIssue, issue),
  updateIssue: (id, changes) => ipcRenderer.invoke(IpcChannel.updateIssue, id, changes),
  deleteIssue: (id) => ipcRenderer.invoke(IpcChannel.deleteIssue, id),
  listScheduledTasks: () => ipcRenderer.invoke(IpcChannel.listScheduledTasks),
  createScheduledTask: (draft) => ipcRenderer.invoke(IpcChannel.createScheduledTask, draft),
  updateScheduledTask: (id, changes) =>
    ipcRenderer.invoke(IpcChannel.updateScheduledTask, id, changes),
  deleteScheduledTask: (id) => ipcRenderer.invoke(IpcChannel.deleteScheduledTask, id),
  runScheduledTask: (request) => ipcRenderer.invoke(IpcChannel.runScheduledTask, request),
  onScheduledTasksChanged: (listener) => subscribe(IpcChannel.scheduledTasksChanged, listener),
  onScheduledRunFailed: (listener) => subscribe(IpcChannel.scheduledRunFailed, listener),
  setKeepAwake: (on) => ipcRenderer.send(IpcChannel.setKeepAwake, on),
  warmIssueNaming: () => ipcRenderer.send(IpcChannel.warmIssueNaming),
  nameIssue: (naming) => ipcRenderer.invoke(IpcChannel.nameIssue, naming),
  stopNamingIssue: (run) => ipcRenderer.send(IpcChannel.stopNamingIssue, run),
  sendIssueToAgent: (projectRoot, issueId, agentId) =>
    ipcRenderer.invoke(IpcChannel.sendIssueToAgent, projectRoot, issueId, agentId),
  addIssueMedia: (placeId, type, bytes, source) =>
    ipcRenderer.invoke(IpcChannel.addIssueMedia, placeId, type, bytes, source),
  tidyIssueMedia: (kept) => ipcRenderer.send(IpcChannel.tidyIssueMedia, kept),
  onIssuesChanged: (listener) => subscribe(IpcChannel.issuesChanged, listener),
  onIssuesDeleted: (listener) => subscribe(IpcChannel.issuesDeleted, listener),
  listQueue: () => ipcRenderer.invoke(IpcChannel.listQueue),
  enqueueIssue: (issueId, agentId) => ipcRenderer.invoke(IpcChannel.enqueueIssue, issueId, agentId),
  dequeueIssue: (issueId) => ipcRenderer.invoke(IpcChannel.dequeueIssue, issueId),
  setQueuedAgent: (issueId, agentId) =>
    ipcRenderer.invoke(IpcChannel.setQueuedAgent, issueId, agentId),
  takeKeptQueue: (kept) => ipcRenderer.invoke(IpcChannel.takeKeptQueue, kept),
  setAutoStartLimit: (limit) => ipcRenderer.send(IpcChannel.setAutoStartLimit, limit),
  onQueueChanged: (listener) => subscribe(IpcChannel.queueChanged, listener),
  onSessionStartRequested: (listener) => subscribe(IpcChannel.sessionStartRequested, listener),
  answerSessionStart: (requestId, answer) =>
    ipcRenderer.send(IpcChannel.answerSessionStart, requestId, answer),
  writeClipboardText: (text) => ipcRenderer.send(IpcChannel.writeClipboardText, text),
  writeClipboardPicture: (png) => ipcRenderer.invoke(IpcChannel.writeClipboardPicture, png),
  saveFile: (name, bytes) => ipcRenderer.invoke(IpcChannel.saveFile, name, bytes),
  openExternalLink: (url) => ipcRenderer.send(IpcChannel.openExternalLink, url),
  siteIcon: (site) => ipcRenderer.invoke(IpcChannel.siteIcon, site),
  typedFileAddress: (text) => ipcRenderer.invoke(IpcChannel.typedFileAddress, text),
  onBrowserOpenRequested: (listener) => subscribe(IpcChannel.browserOpenRequested, listener),
  onBrowserKey: (listener) => subscribe(IpcChannel.browserKey, listener),
  onBrowserTabRequested: (listener) => subscribe(IpcChannel.browserTabRequested, listener),
  answerBrowserTab: (requestId, answer) =>
    ipcRenderer.send(IpcChannel.answerBrowserTab, requestId, answer),
  browserReady: () => ipcRenderer.invoke(IpcChannel.browserReady),
  onBrowserTabCommand: (listener) => subscribe(IpcChannel.browserTabCommand, listener),
  listBrowserExtensions: () => ipcRenderer.invoke(IpcChannel.listBrowserExtensions),
  turnBrowserExtension: (id, on) => ipcRenderer.invoke(IpcChannel.turnBrowserExtension, id, on),
  onExtensionButtonsChanged: (listener) => subscribe(IpcChannel.extensionButtonsChanged, listener),
  pressExtensionButton: (id, contentsId) =>
    ipcRenderer.invoke(IpcChannel.pressExtensionButton, id, contentsId),
  onExtensionPopupRequested: (listener) => subscribe(IpcChannel.extensionPopupRequested, listener),
  getRemoteState: () => ipcRenderer.invoke(IpcChannel.getRemoteState),
  onRemoteStateChanged: (listener) => subscribe(IpcChannel.remoteStateChanged, listener),
  setRemoteSharing: (on) => ipcRenderer.invoke(IpcChannel.setRemoteSharing, on),
  setRelay: (address) => ipcRenderer.invoke(IpcChannel.setRelay, address),
  startPairing: () => ipcRenderer.send(IpcChannel.startPairing),
  stopPairing: (linkCopied) => ipcRenderer.send(IpcChannel.stopPairing, linkCopied),
  onComputerPaired: (listener) => subscribe(IpcChannel.computerPaired, listener),
  removePairedComputer: (id) => ipcRenderer.send(IpcChannel.removePairedComputer, id),
  addComputer: (address, code, replacing) =>
    ipcRenderer.invoke(IpcChannel.addComputer, address, code, replacing),
  addComputerByLink: (link, replacing) =>
    ipcRenderer.invoke(IpcChannel.addComputerByLink, link, replacing),
  removeComputer: (id) => ipcRenderer.send(IpcChannel.removeComputer, id),
  reconnectComputer: (id) => ipcRenderer.send(IpcChannel.reconnectComputer, id),
  openLocalNetworkSettings: () => ipcRenderer.send(IpcChannel.openLocalNetworkSettings),
}

contextBridge.exposeInMainWorld('hoot', api)
