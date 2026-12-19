import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { QueuedAgent, QueuedIssue } from '../../shared/work-queue'
import { databaseFile } from '../database/database'
import { openTestDatabase } from '../database/test-support'
import { ProjectStore } from '../projects/project-store'
import { removeTestFolder } from '../test-support'
import { IssueStore } from './issue-store'
import { WorkQueue } from './work-queue'

let directory: string
let file: string
let clock: number
const databases: DatabaseSync[] = []

const claude: QueuedAgent = {
  id: 'agent-claude',
  name: 'Claude Code',
  harness: 'claude',
  providerId: 'claude-subscription',
}
const codex: QueuedAgent = {
  id: 'agent-codex',
  name: 'Codex',
  harness: 'codex',
  providerId: 'openai',
}

/** Opens the database the way Hoot does when it starts, with a clock the test sets. */
function start() {
  const db = openTestDatabase(file)
  databases.push(db)
  const projects = new ProjectStore(db)
  const issues = new IssueStore(db, () => clock)
  const queue = new WorkQueue(db, issues, () => clock)
  const project = projects.add('/work/alpha').project
  const issue = (title: string) =>
    issues.create({
      projectId: project.id,
      title,
      description: '',
      status: 'todo',
      priority: 0,
    })!
  return { db, projects, issues, queue, issue }
}

beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-queue-'))
  file = databaseFile(directory)
  clock = 1_000_000
})

afterEach(async () => {
  for (const db of databases.splice(0)) db.close()
  await removeTestFolder(directory)
})

describe('WorkQueue', () => {
  it('adds issues for agents, in the order they were added, and keeps them', () => {
    const { queue, issue } = start()
    const first = issue('First')
    const second = issue('Second')
    expect(queue.enqueue(second.id, claude)).toBe(true)
    clock += 10
    expect(queue.enqueue(first.id, codex)).toBe(true)
    const expected: QueuedIssue[] = [
      { issueId: second.id, agent: claude, queuedAt: 1_000_000 },
      { issueId: first.id, agent: codex, queuedAt: 1_000_010 },
    ]
    expect(queue.list()).toEqual(expected)
    databases.pop()!.close()
    expect(start().queue.list()).toEqual(expected)
  })

  it('moves an issue added again to the end, for the agent it was added for then', () => {
    const { queue, issue } = start()
    const first = issue('First')
    const second = issue('Second')
    queue.enqueue(first.id, claude)
    clock += 10
    queue.enqueue(second.id, claude)
    clock += 10
    queue.enqueue(first.id, codex)
    expect(queue.list().map((entry) => [entry.issueId, entry.agent.id, entry.queuedAt])).toEqual([
      [second.id, 'agent-claude', 1_000_010],
      [first.id, 'agent-codex', 1_000_020],
    ])
  })

  it('adds no issue that is not there', () => {
    const { queue } = start()
    expect(queue.enqueue(42, claude)).toBe(false)
    expect(queue.list()).toEqual([])
  })

  it('queues an issue for another agent in the same place, and none that is not queued', () => {
    const { queue, issue } = start()
    const first = issue('First')
    const second = issue('Second')
    queue.enqueue(first.id, claude)
    clock += 10
    queue.enqueue(second.id, claude)
    expect(queue.setAgent(first.id, codex)).toBe(true)
    expect(queue.list()).toEqual([
      { issueId: first.id, agent: codex, queuedAt: 1_000_000 },
      { issueId: second.id, agent: claude, queuedAt: 1_000_010 },
    ])
    expect(queue.setAgent(42, codex)).toBe(false)
  })

  it('says each change once it is saved, also an issue in it deleted', () => {
    const { queue, issues, issue } = start()
    const first = issue('First')
    const second = issue('Second')
    const said: number[][] = []
    queue.on('changed', (queued) => said.push(queued.map((entry) => entry.issueId)))
    queue.enqueue(first.id, claude)
    queue.enqueue(second.id, claude)
    queue.dequeue(first.id)
    // Out already: nothing changes.
    queue.dequeue(first.id)
    issues.delete(second.id)
    expect(said).toEqual([[first.id], [first.id, second.id], [second.id], []])
  })

  it('says nothing for a change of an issue that leaves the queue as it was', () => {
    const { queue, issues, issue } = start()
    const first = issue('First')
    queue.enqueue(first.id, claude)
    const said: unknown[] = []
    queue.on('changed', (queued) => said.push(queued))
    issues.update(first.id, { title: 'First, renamed' })
    issue('Third')
    expect(said).toEqual([])
  })

  it('takes in what a window kept: the issues still there and not queued, in their places', () => {
    const { queue, issue } = start()
    const first = issue('First')
    const second = issue('Second')
    queue.enqueue(first.id, claude)
    queue.takeKept([
      { issueId: first.id, agent: codex, queuedAt: 5 },
      { issueId: second.id, agent: codex, queuedAt: 7 },
      { issueId: 99, agent: codex, queuedAt: 9 },
    ])
    expect(queue.list()).toEqual([
      { issueId: second.id, agent: codex, queuedAt: 7 },
      { issueId: first.id, agent: claude, queuedAt: 1_000_000 },
    ])
  })
})
