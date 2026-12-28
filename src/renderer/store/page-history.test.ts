import { describe, expect, it } from 'vitest'
import {
  canStep,
  changesPage,
  currentEntry,
  emptyHistory,
  filePage,
  forget,
  isProjectPage,
  isSettingsPage,
  newTabPage,
  projectPage,
  samePage,
  sessionPage,
  settingsPage,
  startPage,
  step,
  visit,
  type Page,
  type PageHistory,
} from './page-history'

/** The folder of the files, and a worktree of its project. */
const G = { projectRoot: '/G', worktreePath: null }
const worktree = { projectRoot: '/G', worktreePath: '/W/G/x' }

/**
 * Session pages by session id, pages of files by name, a project's own two,
 * another's tasks, a new tab, and the settings.
 */
const page = {
  s1: sessionPage('s1'),
  s2: sessionPage('s2'),
  s3: sessionPage('s3'),
  tasks: projectPage(G, 'tasks'),
  a: filePage(G, 'a.ts'),
  b: filePage(G, 'b.ts'),
  c: filePage(G, 'c.ts'),
  H: projectPage({ projectRoot: '/H', worktreePath: null }, 'tasks'),
  scheduled: projectPage(G, 'scheduled'),
  n: newTabPage(G, '1'),
  settings: settingsPage,
} satisfies Record<string, Page>

type Name = keyof typeof page

const history = (names: Name[], index: number): PageHistory => ({
  entries: names.map((name) => page[name]),
  index,
})

const sessions = (...ids: string[]) => {
  const closed = new Set(ids)
  return (gone: Page) => gone.kind === 'session' && closed.has(gone.sessionId)
}

/** The pages of files of `/G` that closed. */
const files = (...paths: string[]) => {
  const closed = new Set(paths)
  return (gone: Page) => gone.kind === 'file' && closed.has(gone.path)
}

/** The new tabs whose place something took. */
const newTabs = (gone: Page) => gone.kind === 'new-tab'

/** The own pages of a project that was removed. */
const project = (root: string) => (gone: Page) =>
  isProjectPage(gone) && gone.folder.projectRoot === root

/** Steps back or forward, failing when there is no entry that way. */
function go(from: PageHistory, offset: -1 | 1): PageHistory {
  const to = step(from, offset)
  if (!to) throw new Error(`cannot step ${offset} from ${JSON.stringify(from)}`)
  return to
}

describe('samePage', () => {
  it('compares pages by what they show', () => {
    expect(samePage(page.s1, sessionPage('s1'))).toBe(true)
    expect(samePage(page.s1, page.s2)).toBe(false)
    expect(samePage(page.tasks, page.a)).toBe(false)
    expect(samePage(null, null)).toBe(true)
    expect(samePage(page.s1, null)).toBe(false)
  })

  it('takes a file in another folder for another page', () => {
    expect(samePage(page.a, { kind: 'file', folder: { ...G }, path: 'a.ts' })).toBe(true)
    expect(samePage(page.a, filePage(worktree, 'a.ts'))).toBe(false)
    expect(samePage(page.a, page.b)).toBe(false)
    expect(samePage(page.a, page.s1)).toBe(false)
  })

  it('takes what each worktree changed for another page, none of a project itself', () => {
    const changes = changesPage('/G', '/W/G/x')
    expect(samePage(changes, changesPage('/G', '/W/G/x'))).toBe(true)
    expect(samePage(changes, changesPage('/G', '/W/G/y'))).toBe(false)
    expect(samePage(changes, filePage(worktree, 'a.ts'))).toBe(false)
    expect(isProjectPage(changes)).toBe(false)
  })

  it('takes each own page of each project for another page, and in the row of each folder', () => {
    expect(samePage(page.tasks, { kind: 'tasks', folder: { ...G } })).toBe(true)
    expect(samePage(page.tasks, page.H)).toBe(false)
    expect(samePage(page.tasks, projectPage(worktree, 'tasks'))).toBe(false)
    expect(samePage(page.tasks, page.a)).toBe(false)
    expect(samePage(page.scheduled, page.tasks)).toBe(false)
    const { tasks, scheduled, a, n, settings } = page
    expect([tasks, scheduled].map(isProjectPage)).toEqual([true, true])
    expect([a, n, settings].map(isProjectPage)).toEqual([false, false, false])
  })

  it('takes each new tab for another page, wherever its folder is', () => {
    expect(samePage(page.n, newTabPage({ ...G }, '1'))).toBe(true)
    expect(samePage(page.n, newTabPage(G, '2'))).toBe(false)
    expect(samePage(page.n, page.tasks)).toBe(false)
  })

  it('takes the page a session is started from for one in each folder', () => {
    expect(samePage(startPage(G), startPage({ ...G }))).toBe(true)
    expect(samePage(startPage(G), startPage(worktree))).toBe(false)
    expect([page.s1, page.n, page.tasks].map((other) => samePage(startPage(G), other))).toEqual([
      false,
      false,
      false,
    ])
    expect(isProjectPage(startPage(G))).toBe(false)
  })

  it('takes the settings for one page, which is neither a session nor a project page', () => {
    expect(samePage(page.settings, { kind: 'settings' })).toBe(true)
    expect([page.s1, page.tasks, page.a].map((other) => samePage(page.settings, other))).toEqual([
      false,
      false,
      false,
    ])
    expect(samePage(page.s1, page.settings)).toBe(false)
    expect([page.settings, page.s1, page.tasks, null].map(isSettingsPage)).toEqual([
      true,
      false,
      false,
      false,
    ])
  })
})

describe('visit', () => {
  it('adds each newly shown page as the current entry', () => {
    let shown = visit(emptyHistory, page.s1)
    shown = visit(shown, page.tasks)
    shown = visit(shown, page.a)
    expect(shown).toEqual(history(['s1', 'tasks', 'a'], 2))
  })

  it('drops the entries after the current one', () => {
    expect(visit(history(['s1', 's2', 's3'], 1), page.s1)).toEqual(history(['s1', 's2', 's1'], 2))
    expect(visit(history(['s1', 'tasks', 'a'], 0), page.a)).toEqual(history(['s1', 'a'], 1))
  })

  it('adds nothing when the current entry is the page already', () => {
    expect(visit(history(['s1', 'tasks', 's3'], 1), projectPage(G, 'tasks'))).toEqual(
      history(['s1', 'tasks'], 1),
    )
  })

  it('starts over when there is no current entry', () => {
    expect(visit(history(['s2'], -1), page.tasks)).toEqual(history(['tasks'], 0))
  })
})

describe('step', () => {
  it('moves the current entry back and forward without changing the entries', () => {
    const shown = history(['s1', 'tasks', 'a'], 2)
    expect(step(shown, -1)).toEqual(history(['s1', 'tasks', 'a'], 1))
    expect(step(go(shown, -1), 1)).toEqual(shown)
    expect(currentEntry(go(go(shown, -1), -1))).toEqual(page.s1)
  })

  it('does nothing past either end, or without a current entry', () => {
    expect(step(history(['s1', 's2'], 0), -1)).toBeNull()
    expect(step(history(['s1', 's2'], 1), 1)).toBeNull()
    expect(step(emptyHistory, -1)).toBeNull()
    expect(step(history(['s1'], -1), 1)).toBeNull()
    expect(canStep(history(['s1', 's2'], 0), 1)).toBe(true)
    expect(canStep(history(['s1', 's2'], 0), -1)).toBe(false)
    expect(currentEntry(emptyHistory)).toBeNull()
  })

  it('passes over the pages it is told to, such as those on screen already', () => {
    // From b, with s1 beside it, which was gone to after a: back to a, and to b again.
    const beside = sessions('s1')
    const shown = history(['s1', 'a', 's1', 'b'], 3)
    const back = step(shown, -1, beside)
    expect(back).toEqual(history(['s1', 'a', 's1', 'b'], 1))
    expect(step(back!, 1, beside)).toEqual(shown)
    expect(step(back!, -1, beside)).toBeNull()
  })
})

describe('forget', () => {
  it('removes the entries of pages that are gone, keeping the current one', () => {
    expect(forget(history(['s1', 's3', 's2'], 0), sessions('s2'))).toEqual(history(['s1', 's3'], 0))
    expect(forget(history(['s2', 's1', 's2', 's3'], 3), sessions('s2'))).toEqual(
      history(['s1', 's3'], 1),
    )
  })

  it('makes the entry before a removed current entry current, or none', () => {
    expect(forget(history(['s1', 's3'], 1), sessions('s3'))).toEqual(history(['s1'], 0))
    expect(forget(history(['s1', 's2', 's3'], 0), sessions('s1'))).toEqual(
      history(['s2', 's3'], -1),
    )
    expect(forget(history(['s1'], 0), sessions('s1'))).toEqual(emptyHistory)
  })

  it('merges entries of the same page that end up next to each other', () => {
    expect(forget(history(['s1', 's2', 's1', 's3'], 2), sessions('s2'))).toEqual(
      history(['s1', 's3'], 0),
    )
    expect(forget(history(['s1', 's2', 's1', 's2', 's1'], 4), sessions('s2'))).toEqual(
      history(['s1'], 0),
    )
    expect(forget(history(['s3', 's1', 's2', 's1'], 1), sessions('s2'))).toEqual(
      history(['s3', 's1'], 1),
    )
  })

  it('removes the pages of files, merging what ends up next to each other', () => {
    expect(forget(history(['s1', 'tasks', 'c'], 2), files('c.ts'))).toEqual(
      history(['s1', 'tasks'], 1),
    )
    expect(forget(history(['tasks', 'c', 'tasks', 'a'], 2), files('c.ts'))).toEqual(
      history(['tasks', 'a'], 0),
    )
    expect(forget(history(['a', 'c', 's1'], 1), files('a.ts', 'c.ts'))).toEqual(history(['s1'], -1))
  })
})

describe("the projects' own pages among the pages", () => {
  it('go once their projects are removed', () => {
    expect(forget(history(['s1', 'tasks', 'H'], 1), project('/G'))).toEqual(history(['s1', 'H'], 0))
    expect(forget(history(['tasks', 'H'], 0), project('/G'))).toEqual(history(['H'], -1))
    expect(forget(history(['H', 'tasks', 'scheduled'], 2), project('/G'))).toEqual(
      history(['H'], 0),
    )
  })
})

describe('new tabs among the pages', () => {
  it('leave no entry once something took their place', () => {
    const shown = visit(visit(history(['s1'], 0), page.n), page.a)
    expect(forget(shown, newTabs)).toEqual(history(['s1', 'a'], 1))
    // What was shown before the new tab, opened again from it, is one entry.
    expect(forget(visit(visit(history(['s1'], 0), page.n), page.s1), newTabs)).toEqual(
      history(['s1'], 0),
    )
  })
})

describe('the settings among the pages', () => {
  it('are recorded as any page shown, once while they are shown', () => {
    let shown = visit(visit(emptyHistory, page.s1), page.settings)
    expect(shown).toEqual(history(['s1', 'settings'], 1))
    expect(visit(shown, page.settings)).toEqual(shown)
    // Back to s1, then the settings again: the way forward is dropped as for any page.
    shown = visit(visit(go(shown, -1), page.tasks), page.settings)
    expect(shown).toEqual(history(['s1', 'tasks', 'settings'], 2))
    expect(currentEntry(go(shown, -1))).toEqual(page.tasks)
    expect(currentEntry(go(go(shown, -1), 1))).toEqual(page.settings)
  })

  it('stay when other pages are gone, which leaves nothing before them', () => {
    const shown = forget(history(['s1', 'c', 'settings', 's2'], 2), (gone) =>
      gone.kind === 'session' ? gone.sessionId === 's1' : files('c.ts')(gone),
    )
    expect(shown).toEqual(history(['settings', 's2'], 0))
    expect(canStep(shown, -1)).toBe(false)
  })

  it('leave no way forward once they are forgotten without a page before them', () => {
    const shown = forget(history(['settings', 's2', 'settings'], 0), isSettingsPage)
    expect(shown).toEqual(history(['s2'], -1))
    expect([canStep(shown, -1), canStep(shown, 1), currentEntry(shown)]).toEqual([
      false,
      false,
      null,
    ])
    expect(forget(history(['settings'], 0), isSettingsPage)).toEqual(emptyHistory)
  })
})

describe('going back and forward among pages', () => {
  it('follows the sessions shown, closed and shown again', () => {
    // Three sessions, each shown as it starts.
    let shown = visit(visit(visit(emptyHistory, page.s1), page.s2), page.s3)
    expect([canStep(shown, -1), canStep(shown, 1)]).toEqual([true, false])
    // Back twice, then forward twice.
    shown = go(go(shown, -1), -1)
    expect(currentEntry(shown)).toEqual(page.s1)
    expect(step(shown, -1)).toBeNull()
    shown = go(go(shown, 1), 1)
    expect(currentEntry(shown)).toEqual(page.s3)
    // Back to s2, then s1 is shown from the sidebar: the way forward is gone.
    shown = visit(go(shown, -1), page.s1)
    expect(canStep(shown, 1)).toBe(false)
    shown = go(go(shown, -1), -1)
    expect([currentEntry(shown), shown.entries]).toEqual([page.s1, [page.s1, page.s2, page.s1]])
    // ⌘3 shows s3, then ⌘⇧[ the session before it in the sidebar.
    shown = visit(visit(shown, page.s3), page.s2)
    expect(currentEntry(go(shown, -1))).toEqual(page.s3)
    shown = go(go(shown, -1), -1)
    expect(currentEntry(shown)).toEqual(page.s1)
    // s2 closes while s1 is shown.
    shown = forget(shown, sessions('s2'))
    expect(shown).toEqual(history(['s1', 's3'], 0))
    // s3 closes while it is shown; Hoot then shows s1.
    shown = visit(forget(go(shown, 1), sessions('s3')), page.s1)
    expect(shown).toEqual(history(['s1'], 0))
    expect([canStep(shown, -1), canStep(shown, 1)]).toEqual([false, false])
  })

  it("leaves a project's tasks once when the file shown between two visits of them closes", () => {
    let shown = visit(visit(visit(visit(emptyHistory, page.tasks), page.b), page.tasks), {
      kind: 'file',
      folder: G,
      path: 'b.ts',
    })
    shown = forget(shown, files('b.ts'))
    shown = visit(shown, page.tasks)
    expect(shown).toEqual(history(['tasks'], 0))
    expect([canStep(shown, -1), canStep(shown, 1)]).toEqual([false, false])
  })
})
