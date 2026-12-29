import { folderKey, type PanelFolder } from '../../shared/files'

/** The pages each project has of its own, which the sidebar leads to: Tasks and Scheduled, which show the same in all of them. */
export type ProjectPageKind = 'tasks' | 'scheduled'

/** A project's own page, by the project's root, another computer's as `remotePath` makes it. */
export interface ProjectPage {
  kind: ProjectPageKind
  projectRoot: string
}

/** What a worktree changed, by its root and its project's. */
export interface ChangesPage {
  kind: 'changes'
  projectRoot: string
  worktreePath: string
}

/**
 * The page of a new tab in the row of a folder, by an id of its own: it
 * offers what can open there, which then takes its place (see `openTab`).
 */
export interface NewTabPage {
  kind: 'new-tab'
  folder: PanelFolder
  id: string
}

/**
 * What the left side of a folder's row shows without a session: it offers
 * the agents that a session can be started with there.
 */
export interface StartPage {
  kind: 'start'
  folder: PanelFolder
}

/**
 * What the window shows and the user is in: in its main area, on the left
 * the session of an agent or the page that one is started from, and on the
 * right, in the panes of the row of tabs, a Terminal session, an open file, a
 * web page, what a worktree changed or the page of a new tab; or in place of
 * both sides, a project's own page; or in place of the sidebar and the main
 * area, the settings. A web page names its row of tabs (see `tabStrip`), with
 * its browser tab's id (see `browser-store.ts`).
 */
export type Page =
  | { kind: 'session'; sessionId: string }
  | StartPage
  | { kind: 'file'; folder: PanelFolder; path: string }
  | { kind: 'browser'; strip: string; id: string }
  | ChangesPage
  | ProjectPage
  | NewTabPage
  | { kind: 'settings' }

export function sessionPage(sessionId: string): Page {
  return { kind: 'session', sessionId }
}

export function filePage(folder: PanelFolder, path: string): Page {
  return { kind: 'file', folder, path }
}

export function browserPage(strip: string, id: string): Page {
  return { kind: 'browser', strip, id }
}

export function changesPage(projectRoot: string, worktreePath: string): ChangesPage {
  return { kind: 'changes', projectRoot, worktreePath }
}

export function projectPage(projectRoot: string, kind: ProjectPageKind): ProjectPage {
  return { kind, projectRoot }
}

export function newTabPage(folder: PanelFolder, id: string): NewTabPage {
  return { kind: 'new-tab', folder, id }
}

export function startPage(folder: PanelFolder): StartPage {
  return { kind: 'start', folder }
}

export const settingsPage: Page = { kind: 'settings' }

/** Whether a page is one of a project's own. */
export function isProjectPage(page: Page): page is ProjectPage {
  switch (page.kind) {
    case 'tasks':
    case 'scheduled':
      return true
    default:
      return false
  }
}

export function isSettingsPage(page: Page | null): boolean {
  return page?.kind === 'settings'
}

/** Whether two pages are the same page. */
export function samePage(a: Page | null, b: Page | null): boolean {
  if (a === null || b === null) return a === b
  switch (a.kind) {
    case 'session':
      return b.kind === 'session' && b.sessionId === a.sessionId
    case 'file':
      return b.kind === 'file' && folderKey(b.folder) === folderKey(a.folder) && b.path === a.path
    case 'browser':
      return b.kind === 'browser' && b.id === a.id
    case 'changes':
      return b.kind === 'changes' && b.worktreePath === a.worktreePath
    case 'new-tab':
      return b.kind === 'new-tab' && b.id === a.id
    case 'start':
      return b.kind === 'start' && folderKey(b.folder) === folderKey(a.folder)
    case 'tasks':
    case 'scheduled':
      return b.kind === a.kind && b.projectRoot === a.projectRoot
    case 'settings':
      return b.kind === 'settings'
  }
}

/**
 * The pages the window has shown, one after another, for going back and
 * forward between them the way a browser does. It lasts until Hoot quits.
 */
export interface PageHistory {
  /** The pages, in the order they were shown. */
  readonly entries: readonly Page[]
  /** Where the current entry is in `entries`; -1 when there is none. */
  readonly index: number
}

export const emptyHistory: PageHistory = { entries: [], index: -1 }

/**
 * Records that the window shows a page other than by going back or forward:
 * the entries after the current one go (all of them when there is no current
 * entry), and the page is added as the new current entry unless the current
 * entry is that page already.
 */
export function visit(history: PageHistory, page: Page): PageHistory {
  const kept = history.entries.slice(0, history.index + 1)
  if (samePage(kept.at(-1) ?? null, page)) return { entries: kept, index: kept.length - 1 }
  return { entries: [...kept, page], index: kept.length }
}

/**
 * Removes the entries of pages that are gone, such as a closed session's.
 * When the current entry goes, the one before it becomes current (or none,
 * without one before it). Entries of the same page that end up next to each
 * other become one.
 */
export function forget(history: PageHistory, gone: (page: Page) => boolean): PageHistory {
  const entries: Page[] = []
  let index = -1
  history.entries.forEach((page, position) => {
    if (!gone(page) && !samePage(entries.at(-1) ?? null, page)) entries.push(page)
    if (position === history.index) index = entries.length - 1
  })
  return { entries, index }
}

/**
 * The history after going back (`-1`) or forward (`1`) to the nearest entry
 * that way whose page `passes` does not pass over, or `null` when there is
 * none.
 */
export function step(
  history: PageHistory,
  offset: -1 | 1,
  passes: (page: Page) => boolean = () => false,
): PageHistory | null {
  const { entries } = history
  if (history.index === -1) return null
  let index = history.index + offset
  while (entries[index] !== undefined && passes(entries[index]!)) index += offset
  return entries[index] === undefined ? null : { entries, index }
}

export function canStep(history: PageHistory, offset: -1 | 1): boolean {
  return step(history, offset) !== null
}

/** The page of the current entry. */
export function currentEntry(history: PageHistory): Page | null {
  return history.entries[history.index] ?? null
}
