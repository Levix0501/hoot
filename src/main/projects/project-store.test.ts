import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { databaseFile } from '../database/database'
import { openTestDatabase } from '../database/test-support'
import { removeTestFolder } from '../test-support'
import { ProjectStore } from './project-store'

let directory: string
let file: string
const databases: DatabaseSync[] = []

/** Opens the database the way Hoot does when it starts. */
function start(): ProjectStore {
  const db = openTestDatabase(file)
  databases.push(db)
  return new ProjectStore(db)
}

beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-projects-'))
  file = databaseFile(directory)
})

afterEach(async () => {
  for (const db of databases.splice(0)) db.close()
  await removeTestFolder(directory)
})

describe('ProjectStore', () => {
  it('starts empty, also with a projects.json beside the database', () => {
    fs.writeFileSync(
      path.join(directory, 'projects.json'),
      JSON.stringify({ projects: [{ root: '/work/alpha' }] }),
    )
    expect(start().list()).toEqual([])
  })

  it('adds a project once, at the end of the list, and names it after its folder', () => {
    const store = start()
    const alpha = store.add('/work/alpha')
    expect(alpha).toEqual({
      added: true,
      project: { id: expect.any(Number), root: '/work/alpha', name: 'alpha' },
    })
    const beta = store.add('/work/beta').project
    expect(store.add('/work/alpha')).toEqual({ added: false, project: alpha.project })
    expect(store.list()).toEqual([alpha.project, beta])
    expect(beta.id).not.toBe(alpha.project.id)
    expect(store.find('/work/beta')).toEqual(beta)
    expect(store.find('/work/gamma')).toBeUndefined()
  })

  it('keeps the list and its order across starts', () => {
    const first = start()
    for (const root of ['/work/c', '/work/a', '/work/b']) first.add(root)
    expect(first.remove('/work/a')).toBe(true)
    expect(first.remove('/work/missing')).toBe(false)
    expect(
      start()
        .list()
        .map((project) => project.root),
    ).toEqual(['/work/c', '/work/b'])
  })

  it('brings a removed project back with its id, at the end of the list', () => {
    const store = start()
    const alpha = store.add('/work/alpha').project
    store.add('/work/beta')
    expect(store.remove('/work/alpha')).toBe(true)
    expect(store.remove('/work/alpha')).toBe(false)
    expect(store.find('/work/alpha')).toBeUndefined()
    expect(store.list().map((project) => project.root)).toEqual(['/work/beta'])

    expect(store.add('/work/alpha')).toEqual({ added: true, project: alpha })
    expect(start().list()).toEqual([expect.objectContaining({ root: '/work/beta' }), alpha])
  })

  it('names a project as typed, and keeps the name across starts', () => {
    const store = start()
    const alpha = store.add('/work/alpha', '  My project ')
    expect(alpha).toEqual({
      added: true,
      project: { id: expect.any(Number), root: '/work/alpha', name: 'My project' },
    })
    expect(store.add('/work/beta', ' ').project.name).toBe('beta')
    expect(start().list()).toEqual([
      alpha.project,
      expect.objectContaining({ root: '/work/beta', name: 'beta' }),
    ])
  })

  it('names one in the list anew only when a name is typed, and one added again as if new', () => {
    const store = start()
    const { id } = store.add('/work/alpha', 'First').project
    store.add('/work/beta')
    expect(store.add('/work/alpha')).toEqual({
      added: false,
      project: { id, root: '/work/alpha', name: 'First' },
    })
    expect(store.add('/work/alpha', 'Second')).toEqual({
      added: false,
      project: { id, root: '/work/alpha', name: 'Second' },
    })
    expect(store.list().map((project) => project.name)).toEqual(['Second', 'beta'])
    // Its folder's name, typed, takes back the one it had.
    expect(store.add('/work/alpha', 'alpha').project.name).toBe('alpha')

    store.add('/work/alpha', 'Third')
    store.remove('/work/alpha')
    expect(store.add('/work/alpha')).toEqual({
      added: true,
      project: { id, root: '/work/alpha', name: 'alpha' },
    })
    store.remove('/work/alpha')
    expect(store.add('/work/alpha', 'Fourth').project).toEqual({
      id,
      root: '/work/alpha',
      name: 'Fourth',
    })
  })

  it('puts the projects in another order, and keeps it across starts', () => {
    const store = start()
    const [a, b, c] = ['/work/a', '/work/b', '/work/c'].map((root) => store.add(root).project)
    store.reorder([c!.id, a!.id, b!.id])
    expect(store.list()).toEqual([c, a, b])
    store.reorder([c!.id, b!.id, a!.id])
    expect(start().list()).toEqual([c, b, a])

    // One added afterwards goes to the end.
    const d = store.add('/work/d').project
    expect(store.list()).toEqual([c, b, a, d])
  })

  it('reorders only the projects in the list, and leaves none of them out', () => {
    const store = start()
    const [a, b, c, removed] = ['/work/a', '/work/b', '/work/c', '/work/removed'].map(
      (root) => store.add(root).project,
    )
    store.remove('/work/removed')
    store.reorder([removed!.id, c!.id, 999, c!.id])
    expect(store.list()).toEqual([c, a, b])
    store.reorder([])
    expect(store.list()).toEqual([c, a, b])
  })
})
