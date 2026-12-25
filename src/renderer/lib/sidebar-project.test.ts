import { describe, expect, it } from 'vitest'
import type { Project } from '../../shared/ipc'
import { remotePath, type RemoteComputer } from '../../shared/remote'
import { listedProject, projectTabs, tabAfterHiding } from './sidebar-project'

const project = (id: number, name: string): Project =>
  ({ id, root: `/Users/dev/${name}`, name }) as Project

const computer = (id: string, names: string[]): RemoteComputer =>
  ({
    id,
    name: 'Mac mini',
    connection: 'connected',
    projects: names.map((name, index) => ({ id: index + 1, root: `/Users/mini/${name}`, name })),
  }) as RemoteComputer

const storefront = project(1, 'storefront')
const payments = project(2, 'payments-api')
const macMini = computer('ab'.repeat(32), ['infra', 'docs'])
const infra = remotePath(macMini.id, '/Users/mini/infra')
const docs = remotePath(macMini.id, '/Users/mini/docs')

describe('listedProject', () => {
  it('finds a project by its root, this computer’s or another’s', () => {
    expect(listedProject([storefront, payments], [macMini], payments.root)).toEqual({
      kind: 'local',
      root: payments.root,
      project: payments,
    })
    expect(listedProject([storefront], [macMini], docs)).toEqual({
      kind: 'remote',
      root: docs,
      computer: macMini,
      project: macMini.projects[1],
    })
  })

  it('finds none that is not listed: removed, or of a computer that was', () => {
    expect(listedProject([storefront], [macMini], payments.root)).toBeNull()
    expect(
      listedProject([storefront], [macMini], remotePath(macMini.id, '/Users/mini/gone')),
    ).toBeNull()
    expect(listedProject([storefront], [], docs)).toBeNull()
  })
})

/** With no tab hidden. */
const none = new Set<string>()
const roots = (entries: readonly { root: string }[]) => entries.map(({ root }) => root)

describe('projectTabs', () => {
  it('gives every project a tab: this computer’s, then the others’, in their order', () => {
    const { tabs, hidden } = projectTabs([storefront, payments], [macMini], null, none)
    expect(tabs).toEqual([
      { kind: 'local', root: storefront.root, project: storefront },
      { kind: 'local', root: payments.root, project: payments },
      { kind: 'remote', root: infra, computer: macMini, project: macMini.projects[0] },
      { kind: 'remote', root: docs, computer: macMini, project: macMini.projects[1] },
    ])
    expect(hidden).toEqual([])
  })

  it('shows the project chosen, this computer’s or another’s', () => {
    for (const chosen of [payments.root, docs]) {
      const { shown } = projectTabs([storefront, payments], [macMini], chosen, none)
      expect(shown?.root).toBe(chosen)
    }
  })

  it('shows the first project when none was chosen, or one no longer listed', () => {
    const removed = remotePath('cd'.repeat(32), '/Users/mini/infra')
    for (const chosen of [null, '/Users/dev/gone', removed]) {
      const { shown } = projectTabs([payments, storefront], [macMini], chosen, none)
      expect(shown?.root).toBe(payments.root)
    }
  })

  it('shows the first of another computer’s projects without any here, and nothing without any', () => {
    const empty = computer('cd'.repeat(32), [])
    expect(projectTabs([], [empty, macMini], null, none).shown?.root).toBe(infra)
    expect(projectTabs([], [empty], null, none)).toEqual({ shown: null, tabs: [], hidden: [] })
  })

  it('takes the tabs of hidden projects out, in the same order, whichever computer’s', () => {
    const hiddenRoots = new Set([docs, '/Users/dev/gone', storefront.root])
    const { tabs, hidden } = projectTabs(
      [storefront, payments],
      [macMini],
      payments.root,
      hiddenRoots,
    )
    expect(roots(tabs)).toEqual([payments.root, infra])
    expect(roots(hidden)).toEqual([storefront.root, docs])
  })

  it('shows the first project with a tab once the one chosen is gone', () => {
    const { shown } = projectTabs(
      [storefront, payments],
      [macMini],
      null,
      new Set([storefront.root]),
    )
    expect(shown?.root).toBe(payments.root)
    const local = new Set([storefront.root, payments.root])
    expect(projectTabs([storefront, payments], [macMini], null, local).shown?.root).toBe(infra)
  })

  it('gives the project shown its tab, whether it was chosen or is only the first of all', () => {
    const all = new Set([storefront.root, payments.root])
    const chosen = projectTabs([storefront, payments], [], payments.root, all)
    expect(roots(chosen.tabs)).toEqual([payments.root])
    expect(roots(chosen.hidden)).toEqual([storefront.root])
    const first = projectTabs([storefront, payments], [], null, all)
    expect(first.shown?.root).toBe(storefront.root)
    expect(roots(first.tabs)).toEqual([storefront.root])
  })
})

describe('tabAfterHiding', () => {
  const { tabs } = projectTabs([storefront, payments], [macMini], null, new Set([infra]))

  it('is the next tab, of whichever computer, or that before the last', () => {
    expect(tabAfterHiding(tabs, storefront.root)?.root).toBe(payments.root)
    expect(tabAfterHiding(tabs, payments.root)?.root).toBe(docs)
    expect(tabAfterHiding(tabs, docs)?.root).toBe(payments.root)
  })

  it('is none for the only tab, or a project without one', () => {
    expect(tabAfterHiding(tabs.slice(0, 1), storefront.root)).toBeNull()
    expect(tabAfterHiding(tabs, infra)).toBeNull()
  })
})
