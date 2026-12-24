import { describe, expect, it } from 'vitest'
import type { Project } from '../../shared/ipc'
import { remotePath, type RemoteComputer } from '../../shared/remote'
import { listedProject, sidebarProjectOf } from './sidebar-project'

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

describe('sidebarProjectOf', () => {
  it('shows the project chosen, this computer’s or another’s', () => {
    expect(sidebarProjectOf([storefront, payments], [macMini], payments.root)).toEqual({
      kind: 'local',
      root: payments.root,
      project: payments,
    })
    expect(sidebarProjectOf([storefront], [macMini], docs)).toEqual({
      kind: 'remote',
      root: docs,
      computer: macMini,
      project: macMini.projects[1],
    })
  })

  it('shows the first of this computer’s projects when none was chosen, or one no longer listed', () => {
    expect(sidebarProjectOf([storefront, payments], [macMini], null)?.root).toBe(storefront.root)
    expect(sidebarProjectOf([storefront, payments], [macMini], '/Users/dev/gone')?.root).toBe(
      storefront.root,
    )
    const removed = remotePath('cd'.repeat(32), '/Users/mini/infra')
    expect(sidebarProjectOf([payments], [macMini], removed)?.root).toBe(payments.root)
  })

  it('shows the first of another computer’s projects without any here, and nothing without any', () => {
    expect(sidebarProjectOf([], [computer('cd'.repeat(32), []), macMini], null)?.root).toBe(infra)
    expect(sidebarProjectOf([], [computer('cd'.repeat(32), [])], null)).toBeNull()
  })
})
