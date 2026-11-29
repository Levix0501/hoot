import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { RoutineDraft } from '../../shared/routines'
import { databaseFile } from '../database/database'
import { openTestDatabase } from '../database/test-support'
import { ProjectStore } from '../projects/project-store'
import { removeTestFolder } from '../test-support'
import { RoutineStore } from './routine-store'

let directory: string
let file: string
let clock: number
const databases: DatabaseSync[] = []

function start(): { projects: ProjectStore; routines: RoutineStore } {
  const db = openTestDatabase(file)
  databases.push(db)
  return { projects: new ProjectStore(db), routines: new RoutineStore(db, () => clock) }
}

function draft(overrides: Partial<RoutineDraft> = {}): RoutineDraft {
  return {
    name: 'Sync upstream to mirror',
    prompt: 'Pull upstream/main and push to mirror/main.',
    projectId: null,
    target: 'local',
    agentId: null,
    pinned: false,
    ...overrides,
  }
}

beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-routines-'))
  file = databaseFile(directory)
  clock = 1_000_000
})

afterEach(async () => {
  for (const db of databases.splice(0)) db.close()
  await removeTestFolder(directory)
})

describe('RoutineStore', () => {
  it('creates routines with normalized name and trimmed prompt, and persists them across restarts', () => {
    const { projects, routines } = start()
    const project = projects.add('/work/alpha').project
    const created = routines.create(
      draft({
        name: '  Sync\n  upstream  ',
        prompt: '  Fetch upstream\nPush to mirror  ',
        projectId: project.id,
        target: 'worktree',
        agentId: 'agent-1',
        pinned: true,
      }),
    )
    expect(created).toEqual({
      id: 1,
      name: 'Sync upstream',
      prompt: 'Fetch upstream\nPush to mirror',
      projectId: project.id,
      target: 'worktree',
      agentId: 'agent-1',
      pinned: true,
      lastRunAt: null,
      createdAt: 1_000_000,
      updatedAt: 1_000_000,
    })

    const reopened = start()
    expect(reopened.routines.list()).toEqual([created])
  })

  it('rejects blank names, blank prompts, and unlisted projects', () => {
    const { projects, routines } = start()
    const project = projects.add('/work/alpha').project
    projects.remove(project.root)

    expect(() => routines.create(draft({ name: '   ' }))).toThrow(/name/)
    expect(() => routines.create(draft({ prompt: ' \n\t ' }))).toThrow(/instructions/)
    expect(routines.create(draft({ projectId: project.id }))).toBeNull()
    expect(routines.create(draft({ projectId: 999 }))).toBeNull()
  })

  it('hides routines of a removed project and brings them back when the project is added again', () => {
    const { projects, routines } = start()
    const project = projects.add('/work/alpha').project
    const scoped = routines.create(draft({ projectId: project.id, name: 'Scoped' }))!
    const global = routines.create(draft({ projectId: null, name: 'Global' }))!

    projects.remove(project.root)
    expect(routines.list()).toEqual([global])
    expect(routines.get(scoped.id)).toBeNull()
    expect(routines.update(scoped.id, { name: 'Edited' })).toBeNull()
    expect(routines.delete(scoped.id)).toBe(false)

    projects.add('/work/alpha')
    expect(routines.list()).toEqual([scoped, global])
    expect(routines.get(scoped.id)).toEqual(scoped)
  })

  it('updates fields, keeps updatedAt stable on pin toggles, records runs, duplicates, and deletes', () => {
    const { projects, routines } = start()
    const project = projects.add('/work/alpha').project
    const created = routines.create(draft())!

    clock = 2_000_000
    const pinned = routines.update(created.id, { pinned: true })!
    expect(pinned.pinned).toBe(true)
    expect(pinned.updatedAt).toBe(1_000_000)

    clock = 3_000_000
    const edited = routines.update(created.id, {
      projectId: project.id,
      target: 'worktree',
      agentId: 'codex-1',
    })!
    expect(edited.projectId).toBe(project.id)
    expect(edited.target).toBe('worktree')
    expect(edited.agentId).toBe('codex-1')
    expect(edited.updatedAt).toBe(3_000_000)

    clock = 4_000_000
    const ran = routines.recordRun(created.id)!
    expect(ran.lastRunAt).toBe(4_000_000)
    expect(ran.updatedAt).toBe(3_000_000)

    clock = 5_000_000
    const copy = routines.duplicate(created.id)!
    expect(copy).toMatchObject({
      name: 'Sync upstream to mirror copy',
      prompt: edited.prompt,
      projectId: project.id,
      target: 'worktree',
      agentId: 'codex-1',
      pinned: false,
      lastRunAt: null,
      createdAt: 5_000_000,
    })

    expect(routines.delete(copy.id)).toBe(true)
    expect(routines.delete(copy.id)).toBe(false)
    expect(routines.list()).toEqual([ran])
  })
})
