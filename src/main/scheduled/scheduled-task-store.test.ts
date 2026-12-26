import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { KEPT_RUNS, type ScheduledTaskDraft } from '../../shared/scheduled-tasks'
import { databaseFile } from '../database/database'
import { openTestDatabase } from '../database/test-support'
import { ProjectStore } from '../projects/project-store'
import { removeTestFolder } from '../test-support'
import { ScheduledTaskStore } from './scheduled-task-store'

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE

let directory: string
let file: string
let clock: number
const databases: DatabaseSync[] = []

/** A time of the test's week, whose December 22 is a Tuesday, by the clock of this computer. */
const at = (day: number, hour: number, minute = 0) =>
  new Date(2026, 11, day, hour, minute).getTime()

function start(): { projects: ProjectStore; tasks: ScheduledTaskStore } {
  const db = openTestDatabase(file)
  databases.push(db)
  return { projects: new ProjectStore(db), tasks: new ScheduledTaskStore(db, () => clock) }
}

function draft(overrides: Partial<ScheduledTaskDraft> = {}): ScheduledTaskDraft {
  return {
    name: 'Sync upstream to mirror',
    prompt: 'Pull upstream/main and push to mirror/main.',
    projectId: null,
    target: 'local',
    agentId: null,
    schedule: null,
    pinned: false,
    ...overrides,
  }
}

const dueNames = (tasks: ScheduledTaskStore) => tasks.due().map((task) => task.name)

beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-scheduled-'))
  file = databaseFile(directory)
  clock = at(22, 8, 30)
})

afterEach(async () => {
  for (const db of databases.splice(0)) db.close()
  await removeTestFolder(directory)
})

describe('ScheduledTaskStore', () => {
  it('creates tasks with a normalized name, a trimmed prompt and an even schedule, and persists them across restarts', () => {
    const { projects, tasks } = start()
    const project = projects.add('/work/alpha').project
    const created = tasks.create(
      draft({
        name: '  Sync\n  upstream  ',
        prompt: '  Fetch upstream\nPush to mirror  ',
        projectId: project.id,
        target: 'worktree',
        agentId: 'agent-1',
        schedule: ' 0  9 * *  1-5 ',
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
      schedule: '0 9 * * 1-5',
      paused: false,
      nextRunAt: at(22, 9),
      pinned: true,
      runs: [],
      lastRunAt: null,
      createdAt: clock,
      updatedAt: clock,
    })

    const reopened = start()
    expect(reopened.tasks.list()).toEqual([created])
  })

  it('rejects blank names, blank prompts, what is no schedule, and unlisted projects', () => {
    const { projects, tasks } = start()
    const project = projects.add('/work/alpha').project
    projects.remove(project.root)

    expect(() => tasks.create(draft({ name: '   ' }))).toThrow(/name/)
    expect(() => tasks.create(draft({ prompt: ' \n\t ' }))).toThrow(/instructions/)
    for (const schedule of ['', 'daily', '* * * * *', '0 9 30 2 *']) {
      expect(() => tasks.create(draft({ schedule }))).toThrow(/cron/)
    }
    expect(tasks.create(draft({ projectId: project.id }))).toBeNull()
    expect(tasks.create(draft({ projectId: 999 }))).toBeNull()

    const created = tasks.create(draft())!
    expect(() => tasks.update(created.id, { schedule: '0 25 * * *' })).toThrow(/cron/)
    expect(tasks.list()).toEqual([created])
  })

  it('hides the tasks of a removed project, which then do not run, and brings them back with it', () => {
    const { projects, tasks } = start()
    const project = projects.add('/work/alpha').project
    const schedule = '0 9 * * *'
    const scoped = tasks.create(draft({ projectId: project.id, name: 'Scoped', schedule }))!
    const global = tasks.create(draft({ name: 'Global' }))!

    projects.remove(project.root)
    clock = at(22, 9)
    expect(tasks.list()).toEqual([global])
    expect(tasks.get(scoped.id)).toBeNull()
    expect(tasks.update(scoped.id, { name: 'Edited' })).toBeNull()
    expect(tasks.recordRun(scoped.id, { outcome: 'started', sessionId: 's', message: null })).toBe(
      null,
    )
    expect(tasks.delete(scoped.id)).toBe(false)
    expect(tasks.due()).toEqual([])

    projects.add('/work/alpha')
    clock = at(22, 8, 30)
    expect(tasks.list()).toEqual([scoped, global])
    expect(tasks.get(scoped.id)).toEqual(scoped)
  })

  it('updates fields, and only what a task does counts as a change to it', () => {
    const { projects, tasks } = start()
    const project = projects.add('/work/alpha').project
    const created = tasks.create(draft({ schedule: '0 9 * * *' }))!

    clock += MINUTE
    expect(tasks.update(created.id, { pinned: true })).toEqual({ ...created, pinned: true })
    expect(tasks.update(created.id, { paused: true })).toEqual({
      ...created,
      pinned: true,
      paused: true,
      nextRunAt: null,
    })

    clock += MINUTE
    const changes = {
      name: 'Mirror',
      prompt: 'Mirror it.',
      projectId: project.id,
      target: 'worktree' as const,
      agentId: 'codex-1',
      schedule: '30 10 * * 1',
    }
    const edited = tasks.update(created.id, changes)!
    expect(edited).toEqual({
      ...created,
      ...changes,
      pinned: true,
      paused: true,
      nextRunAt: null,
      updatedAt: clock,
    })
    expect(tasks.get(created.id)).toEqual(edited)
    expect(tasks.update(999, { name: 'None' })).toBeNull()
    expect(tasks.update(created.id, { projectId: 999 })).toBeNull()
  })

  it('never pauses a task that only runs by hand', () => {
    const { tasks } = start()
    const manual = tasks.create(draft())!
    expect(tasks.update(manual.id, { paused: true })?.paused).toBe(false)

    const daily = tasks.create(draft({ schedule: '0 9 * * *' }))!
    tasks.update(daily.id, { paused: true })
    // Given a schedule again, it runs.
    expect(tasks.update(daily.id, { schedule: null })?.paused).toBe(false)
    expect(tasks.update(daily.id, { schedule: '0 9 * * *' })).toMatchObject({
      paused: false,
      nextRunAt: at(22, 9),
    })
  })

  it('has each task due once its time came, until its schedule is followed', () => {
    const { tasks } = start()
    tasks.create(draft({ name: 'By hand' }))
    const nine = tasks.create(draft({ name: 'Nine', schedule: '0 9 * * *' }))!
    const hourly = tasks.create(draft({ name: 'Hourly', schedule: '0 * * * *' }))!
    const paused = tasks.create(draft({ name: 'Paused', schedule: '0 9 * * *' }))!
    tasks.update(paused.id, { paused: true })

    clock = at(22, 9) - 1
    expect(dueNames(tasks)).toEqual([])
    clock = at(22, 9)
    expect(dueNames(tasks)).toEqual(['Nine', 'Hourly'])
    tasks.follow(nine.id)
    expect(dueNames(tasks)).toEqual(['Hourly'])
    tasks.follow(hourly.id)
    expect(dueNames(tasks)).toEqual([])
    expect(tasks.get(nine.id)?.nextRunAt).toBe(at(23, 9))

    clock = at(22, 10)
    expect(dueNames(tasks)).toEqual(['Hourly'])
  })

  it('has a task due once for the times it missed, of the last week', () => {
    const daily = start().tasks.create(draft({ name: 'Daily', schedule: '0 9 * * *' }))!

    // Not running until the next time but one had passed.
    clock = at(24, 12)
    const { tasks } = start()
    expect(dueNames(tasks)).toEqual(['Daily'])
    tasks.follow(daily.id)
    expect(dueNames(tasks)).toEqual([])
    expect(tasks.get(daily.id)?.nextRunAt).toBe(at(25, 9))

    // A time before the last week is over.
    tasks.create(draft({ name: 'Monthly', schedule: '0 9 26 * *' }))
    clock = at(26, 9) + 8 * DAY
    expect(dueNames(tasks)).toEqual(['Daily'])
    clock = at(26, 9) + 6 * DAY
    expect(dueNames(tasks)).toEqual(['Daily', 'Monthly'])
  })

  it('counts from now on as a task gets another schedule or is resumed', () => {
    const { tasks } = start()
    const { id } = tasks.create(draft({ name: 'Task', schedule: '0 9 * * *' }))!

    // Missed while it was paused.
    tasks.update(id, { paused: true })
    clock = at(23, 12)
    tasks.update(id, { paused: false })
    expect(dueNames(tasks)).toEqual([])

    // Eleven had passed already as it was given.
    tasks.update(id, { schedule: '0 11 * * *' })
    expect(dueNames(tasks)).toEqual([])
    clock = at(24, 11)
    expect(dueNames(tasks)).toEqual(['Task'])

    // What does not touch when it runs leaves it due.
    tasks.update(id, { name: 'Renamed', schedule: '0 11 * * *', paused: false })
    expect(dueNames(tasks)).toEqual(['Renamed'])
  })

  it('goes on from the time the clock was set back to', () => {
    const { tasks } = start()
    clock = at(25, 8)
    const { id } = tasks.create(draft({ name: 'Task', schedule: '0 9 * * *' }))!

    clock = at(22, 8)
    expect(dueNames(tasks)).toEqual([])
    clock = at(22, 9)
    expect(dueNames(tasks)).toEqual(['Task'])
    tasks.follow(id)
    clock = at(23, 9)
    expect(dueNames(tasks)).toEqual(['Task'])
  })

  it('duplicates a task without its runs, paused where it has a schedule', () => {
    const { projects, tasks } = start()
    const project = projects.add('/work/alpha').project
    const source = tasks.create(
      draft({
        projectId: project.id,
        target: 'worktree',
        agentId: 'codex-1',
        schedule: '0 9 * * *',
        pinned: true,
      }),
    )!
    tasks.recordRun(source.id, { outcome: 'started', sessionId: 'session-1', message: null })

    clock += MINUTE
    const copy = tasks.duplicate(source.id)!
    expect(copy).toEqual({
      ...source,
      id: source.id + 1,
      name: 'Sync upstream to mirror copy',
      paused: true,
      nextRunAt: null,
      pinned: false,
      createdAt: clock,
      updatedAt: clock,
    })

    const manual = tasks.create(draft())!
    expect(tasks.duplicate(manual.id)?.paused).toBe(false)
    expect(tasks.duplicate(999)).toBeNull()
  })

  it('keeps the latest runs of each task, last first', () => {
    const { tasks } = start()
    const task = tasks.create(draft())!
    const other = tasks.create(draft({ name: 'Other' }))!
    const run = (id: number, sessionId: string) =>
      tasks.recordRun(id, { outcome: 'started', sessionId, message: null })!

    run(other.id, 'other')
    clock += MINUTE
    const ran = run(task.id, 'session-0')
    expect(ran).toEqual({
      ...task,
      lastRunAt: clock,
      runs: [{ id: 2, at: clock, outcome: 'started', sessionId: 'session-0', message: null }],
    })

    for (let index = 1; index <= KEPT_RUNS; index++) run(task.id, `session-${index}`)
    const { runs } = tasks.get(task.id)!
    expect(runs).toHaveLength(KEPT_RUNS)
    expect(runs[0]?.sessionId).toBe(`session-${KEPT_RUNS}`)
    expect(runs.at(-1)?.sessionId).toBe('session-1')
    expect(tasks.list().map((each) => each.runs.length)).toEqual([KEPT_RUNS, 1])
  })

  it('has one run for those that did not start for the same reason, one after another', () => {
    const { tasks } = start()
    const { id } = tasks.create(draft())!
    const failed = (message: string) =>
      tasks.recordRun(id, { outcome: 'failed', sessionId: null, message })!
    const skipped = () =>
      tasks.recordRun(id, { outcome: 'skipped', sessionId: null, message: null })!
    const started = () =>
      tasks.recordRun(id, { outcome: 'started', sessionId: 'session', message: null })!

    started()
    const startedAt = clock
    clock += MINUTE
    skipped()
    clock += MINUTE
    const [again] = skipped().runs
    expect(again).toMatchObject({ outcome: 'skipped', at: clock })
    failed('No agent.')
    failed('No folder.')
    clock += MINUTE
    const task = failed('No folder.')
    expect(task.runs.map(({ outcome, message }) => [outcome, message])).toEqual([
      ['failed', 'No folder.'],
      ['failed', 'No agent.'],
      ['skipped', null],
      ['started', null],
    ])
    expect(task.runs[0]?.at).toBe(clock)
    // Only what started is a run it had.
    expect(task.lastRunAt).toBe(startedAt)

    started()
    expect(started().runs.filter(({ outcome }) => outcome === 'started')).toHaveLength(3)
  })

  it('has the sessions its runs left until they are settled', () => {
    const { tasks } = start()
    const { id } = tasks.create(draft())!
    const other = tasks.create(draft({ name: 'Other' }))!
    for (const sessionId of ['first', 'second', 'third']) {
      tasks.recordRun(id, { outcome: 'started', sessionId, message: null })
    }
    tasks.recordRun(id, { outcome: 'failed', sessionId: null, message: 'No.' })
    tasks.recordRun(other.id, { outcome: 'started', sessionId: 'other', message: null })
    expect(tasks.unsettledRuns(id)).toEqual(['first', 'second', 'third'])

    tasks.settleRun('second')
    tasks.settleRun('none of its')
    expect(tasks.unsettledRuns(id)).toEqual(['first', 'third'])
    expect(tasks.unsettledRuns(other.id)).toEqual(['other'])
    expect(start().tasks.unsettledRuns(id)).toEqual(['first', 'third'])
  })

  it('deletes a task with its runs', () => {
    const { tasks } = start()
    const task = tasks.create(draft())!
    tasks.recordRun(task.id, { outcome: 'started', sessionId: 'session', message: null })
    const other = tasks.create(draft({ name: 'Other' }))!

    expect(tasks.delete(task.id)).toBe(true)
    expect(tasks.delete(task.id)).toBe(false)
    expect(tasks.list()).toEqual([other])
    expect(tasks.unsettledRuns(task.id)).toEqual([])
  })
})
