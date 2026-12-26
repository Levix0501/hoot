import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ScheduledTask } from '../../shared/scheduled-tasks'
import { databaseFile } from '../database/database'
import { openTestDatabase } from '../database/test-support'
import { removeTestFolder } from '../test-support'
import { ScheduledTaskStore } from './scheduled-task-store'
import { Scheduler } from './scheduler'

const SECOND = 1_000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE

let directory: string
let database: DatabaseSync
let tasks: ScheduledTaskStore
let scheduler: Scheduler | null

/** Makes a task that runs every hour, on the hour. */
const hourly = (name: string) =>
  tasks.create({
    name,
    prompt: 'Look for news.',
    projectId: null,
    target: 'local',
    agentId: null,
    schedule: '0 * * * *',
  })!

/** Has a scheduler run the tasks from now on, and says which it ran, and when. */
function schedule(run: (task: ScheduledTask) => Promise<void> = async () => {}) {
  const ran: { name: string; at: Date }[] = []
  scheduler = new Scheduler({ tasks, ready: Promise.resolve() })
  scheduler.start((task) => {
    ran.push({ name: task.name, at: new Date() })
    return run(task)
  })
  return ran
}

const time = (hour: number, minute = 0, second = 0) => new Date(2026, 11, 22, hour, minute, second)

beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-scheduler-'))
  database = openTestDatabase(databaseFile(directory))
  scheduler = null
  vi.useFakeTimers({ now: time(8, 59, 30) })
  tasks = new ScheduledTaskStore(database)
})

afterEach(async () => {
  scheduler?.stop()
  vi.useRealTimers()
  vi.restoreAllMocks()
  database.close()
  await removeTestFolder(directory)
})

describe('Scheduler', () => {
  it('runs each task as the minute begins at which it is due, and once', async () => {
    hourly('News')
    const ran = schedule()
    await vi.advanceTimersByTimeAsync(29 * SECOND)
    expect(ran).toEqual([])
    await vi.advanceTimersByTimeAsync(SECOND)
    expect(ran).toEqual([{ name: 'News', at: time(9) }])
    await vi.advanceTimersByTimeAsync(HOUR - SECOND)
    expect(ran).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(SECOND)
    expect(ran).toEqual([
      { name: 'News', at: time(9) },
      { name: 'News', at: time(10) },
    ])
  })

  it('catches up on what was missed as soon as runs can start', async () => {
    hourly('News')
    vi.setSystemTime(time(12, 20))
    const known = Promise.withResolvers<void>()
    const run = vi.fn<(task: ScheduledTask) => Promise<void>>(async () => {})
    scheduler = new Scheduler({ tasks, ready: known.promise })
    scheduler.start(run)
    await vi.advanceTimersByTimeAsync(10 * SECOND)
    expect(run).not.toHaveBeenCalled()
    known.resolve()
    await vi.advanceTimersByTimeAsync(0)
    expect(run).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(30 * MINUTE)
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('runs those due at a time one after another, each as it is by then', async () => {
    hourly('First')
    const second = hourly('Second')
    const third = hourly('Third')
    const finish: (() => void)[] = []
    const ran = schedule(() => new Promise<void>((resolve) => finish.push(resolve)))
    await vi.advanceTimersByTimeAsync(30 * SECOND)
    expect(ran.map(({ name }) => name)).toEqual(['First'])

    tasks.update(second.id, { paused: true })
    tasks.update(third.id, { name: 'Renamed' })
    // The first takes a while.
    await vi.advanceTimersByTimeAsync(5 * MINUTE)
    finish.shift()?.()
    await vi.advanceTimersByTimeAsync(0)
    expect(ran.map(({ name }) => name)).toEqual(['First', 'Renamed'])

    finish.shift()?.()
    await vi.advanceTimersByTimeAsync(55 * MINUTE)
    expect(ran.map(({ name }) => name)).toEqual(['First', 'Renamed', 'First'])
  })

  it('does not try a task again that could not run, and goes on with the others', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    hourly('Broken')
    hourly('News')
    const ran = schedule(async (task) => {
      if (task.name === 'Broken') throw new Error('No.')
    })
    await vi.advanceTimersByTimeAsync(30 * SECOND)
    expect(ran.map(({ name }) => name)).toEqual(['Broken'])
    expect(error).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(MINUTE)
    expect(ran.map(({ name }) => name)).toEqual(['Broken', 'News'])
  })

  it('tells each time it has looked, every minute', async () => {
    const looked = vi.fn<() => void>()
    scheduler = new Scheduler({ tasks, ready: Promise.resolve(), looked })
    scheduler.start(async () => {})
    await vi.advanceTimersByTimeAsync(0)
    expect(looked).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(30 * SECOND + 2 * MINUTE)
    expect(looked).toHaveBeenCalledTimes(4)
    scheduler.stop()
    await vi.advanceTimersByTimeAsync(HOUR)
    expect(looked).toHaveBeenCalledTimes(4)
  })

  it('runs nothing more once it is stopped', async () => {
    hourly('First')
    hourly('Second')
    const ran = schedule(async () => scheduler?.stop())
    await vi.advanceTimersByTimeAsync(3 * HOUR)
    expect(ran.map(({ name }) => name)).toEqual(['First'])

    // Nor if it is while it still waits to start.
    const known = Promise.withResolvers<void>()
    const run = vi.fn<(task: ScheduledTask) => Promise<void>>(async () => {})
    const late = new Scheduler({ tasks, ready: known.promise })
    late.start(run)
    late.stop()
    known.resolve()
    await vi.advanceTimersByTimeAsync(3 * HOUR)
    expect(run).not.toHaveBeenCalled()
  })
})
