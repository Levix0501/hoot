import { describe, expect, it } from 'vitest'
import type { Project } from '../../shared/ipc'
import { remotePath, type RemoteComputer } from '../../shared/remote'
import { listedProject, projectGroups, projectShown } from './sidebar-project'

const project = (id: number, name: string): Project =>
  ({ id, root: `/Users/dev/${name}`, name }) as Project

const computer = (id: string, name: string, names: string[]): RemoteComputer =>
  ({
    id,
    name,
    connection: 'connected',
    projects: names.map((folder, index) => ({
      id: index + 1,
      root: `/Users/mini/${folder}`,
      name: folder,
    })),
  }) as RemoteComputer

const storefront = project(1, 'storefront')
const payments = project(2, 'payments-api')
const macMini = computer('ab'.repeat(32), 'Mac mini', ['infra', 'docs'])
const empty = computer('cd'.repeat(32), 'Studio', [])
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

/** The groups for `text`, each as its computer's name and its projects' roots. */
const found = (text: string) =>
  projectGroups([storefront, payments], [macMini, empty], text).map((group) => [
    group.computer?.name ?? null,
    group.projects.map(({ root }) => root),
  ])

describe('projectGroups', () => {
  it('lists every project: this computer’s, then each other’s, in their order', () => {
    expect(projectGroups([storefront, payments], [macMini])).toEqual([
      {
        computer: null,
        projects: [
          { kind: 'local', root: storefront.root, project: storefront },
          { kind: 'local', root: payments.root, project: payments },
        ],
      },
      {
        computer: macMini,
        projects: [
          { kind: 'remote', root: infra, computer: macMini, project: macMini.projects[0] },
          { kind: 'remote', root: docs, computer: macMini, project: macMini.projects[1] },
        ],
      },
    ])
  })

  it('lists a computer without projects, but not this one, until something is typed', () => {
    expect(found(' ')).toEqual([
      [null, [storefront.root, payments.root]],
      ['Mac mini', [infra, docs]],
      ['Studio', []],
    ])
    expect(found('studio')).toEqual([])
    expect(projectGroups([], [empty])).toEqual([{ computer: empty, projects: [] }])
    expect(projectGroups([], [])).toEqual([])
  })

  it('finds projects by their names, whatever the case', () => {
    expect(found('API')).toEqual([[null, [payments.root]]])
    expect(found(' fr ')).toEqual([
      [null, [storefront.root]],
      ['Mac mini', [infra]],
    ])
    expect(found('gone')).toEqual([])
  })

  it('finds all of another computer’s projects by its name', () => {
    expect(found('mini')).toEqual([['Mac mini', [infra, docs]]])
  })
})

describe('projectShown', () => {
  it('is the project chosen, this computer’s or another’s', () => {
    for (const chosen of [payments.root, docs]) {
      expect(projectShown([storefront, payments], [macMini], chosen)?.root).toBe(chosen)
    }
  })

  it('is the first project when none was chosen, or one no longer listed', () => {
    const removed = remotePath(empty.id, '/Users/mini/infra')
    for (const chosen of [null, '/Users/dev/gone', removed]) {
      expect(projectShown([payments, storefront], [macMini], chosen)?.root).toBe(payments.root)
    }
  })

  it('is the first of another computer’s projects without any here, and none without any', () => {
    expect(projectShown([], [empty, macMini], null)?.root).toBe(infra)
    expect(projectShown([], [empty], null)).toBeNull()
  })
})
