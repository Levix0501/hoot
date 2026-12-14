import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Dependencies } from '../../shared/dependencies'
import { ISSUE_STATUSES, type NewIssue } from '../../shared/issues'
import type { SubIssues } from '../../shared/sub-issues'
import { databaseFile, transaction } from '../database/database'
import { openTestDatabase } from '../database/test-support'
import { ProjectStore } from '../projects/project-store'
import { removeTestFolder } from '../test-support'
import {
  DependencyError,
  IssueStore,
  SubIssueError,
  type IssueChange,
  type IssueReference,
} from './issue-store'

let directory: string
let file: string
let clock: number
const databases: DatabaseSync[] = []

/** Opens the database the way Hoot does when it starts, with a clock the test sets. */
function start(): { projects: ProjectStore; issues: IssueStore } {
  const db = openTestDatabase(file)
  databases.push(db)
  return { projects: new ProjectStore(db), issues: new IssueStore(db, () => clock) }
}

/** A new issue in the backlog, without a priority. */
function newIssue(
  projectId: number | null,
  title: string,
  changes: Partial<NewIssue> = {},
): NewIssue {
  return { projectId, title, description: '', status: 'backlog', priority: 0, ...changes }
}

beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-issues-'))
  file = databaseFile(directory)
  clock = 1_000_000
})

afterEach(async () => {
  for (const db of databases.splice(0)) db.close()
  await removeTestFolder(directory)
})

describe('IssueStore', () => {
  it('creates issues, with the title trimmed and the description, status, priority and project as given', () => {
    const { projects, issues } = start()
    const project = projects.add('/work/alpha').project
    const created = issues.create(
      newIssue(project.id, ' \t Restore sessions  ', {
        description: '  line one\n\nline two  ',
        status: 'todo',
        priority: 2,
      }),
    )
    expect(created).toEqual({
      id: 1,
      projectId: project.id,
      title: 'Restore sessions',
      description: '  line one\n\nline two  ',
      status: 'todo',
      priority: 2,
      createdAt: 1_000_000,
      completedAt: null,
    })
    clock += 1_000
    const second = issues.create(newIssue(null, 'Second'))
    expect(second).toEqual({
      id: 2,
      projectId: null,
      title: 'Second',
      description: '',
      status: 'backlog',
      priority: 0,
      createdAt: 1_001_000,
      completedAt: null,
    })
    expect(issues.list()).toEqual([created, second])
  })

  it('creates issues without a project while no project is in the list', () => {
    const { issues } = start()
    const solo = issues.create(newIssue(null, 'Solo'))
    expect(solo).toMatchObject({ id: 1, projectId: null, title: 'Solo' })
    expect(issues.list()).toEqual([solo])
    expect(issues.get(1)).toEqual(solo)
  })

  it('records when an issue created done or canceled was completed', () => {
    const { projects, issues } = start()
    const project = projects.add('/work/alpha').project
    expect(issues.create(newIssue(project.id, 'Done', { status: 'done' }))?.completedAt).toBe(
      1_000_000,
    )
    // Every status the shared code knows, the database accepts.
    for (const status of ISSUE_STATUSES) {
      expect(issues.create(newIssue(null, status, { status }))?.status).toBe(status)
    }
  })

  it('refuses a title of nothing but whitespace, and a project not in the list', () => {
    const { projects, issues } = start()
    const project = projects.add('/work/alpha').project
    expect(() => issues.create(newIssue(project.id, ' \t '))).toThrow('An issue needs a title.')
    expect(() => issues.create(newIssue(null, ''))).toThrow('An issue needs a title.')
    expect(issues.create(newIssue(project.id + 1, 'Lost'))).toBeNull()
    projects.remove('/work/alpha')
    expect(issues.create(newIssue(project.id, 'Removed'))).toBeNull()
    expect(issues.list()).toEqual([])
    // A refused issue takes no number.
    expect(issues.create(newIssue(null, 'First'))?.id).toBe(1)
  })

  it('numbers every issue after the highest number given before, whatever its project', () => {
    const { projects, issues } = start()
    const g = projects.add('/work/g').project
    const h = projects.add('/work/h').project
    expect(issues.create(newIssue(g.id, 'G one'))?.id).toBe(1)
    expect(issues.create(newIssue(h.id, 'H one'))?.id).toBe(2)
    expect(issues.create(newIssue(null, 'No project'))?.id).toBe(3)
    // Not even the number of a deleted issue is given again.
    expect(issues.delete(3)).toBe(true)
    expect(issues.create(newIssue(g.id, 'G two'))?.id).toBe(4)
    // Nor are those of a removed project's issues, which stay out of reach meanwhile.
    expect(issues.create(newIssue(h.id, 'H two'))?.id).toBe(5)
    projects.remove('/work/h')
    expect(issues.create(newIssue(null, 'While H is gone'))?.id).toBe(6)
    // Also after the highest numbered issue is deleted, and after a restart.
    issues.delete(6)
    expect(start().issues.create(newIssue(null, 'After a restart'))?.id).toBe(7)
  })

  it("reads a project's issues, and finds an issue only in its project, while the project is in the list", () => {
    const { projects, issues } = start()
    const g = projects.add('/work/g').project
    const h = projects.add('/work/h').project
    const gOne = issues.create(newIssue(g.id, 'G one'))!
    const hOne = issues.create(newIssue(h.id, 'H one'))!
    const loose = issues.create(newIssue(null, 'No project'))!
    const gTwo = issues.create(newIssue(g.id, 'G two'))!
    expect(issues.listInProject(g.id)).toEqual([gOne, gTwo])
    expect(issues.listInProject(h.id)).toEqual([hOne])
    expect(issues.getInProject(g.id, gOne.id)).toEqual(gOne)
    expect(issues.getInProject(g.id, gTwo.id)).toEqual(gTwo)
    expect(issues.getInProject(h.id, hOne.id)).toEqual(hOne)
    // Not an issue of another project or of none, nor a number no issue has.
    expect(issues.getInProject(g.id, hOne.id)).toBeNull()
    expect(issues.getInProject(g.id, loose.id)).toBeNull()
    expect(issues.getInProject(g.id, 0)).toBeNull()
    expect(issues.getInProject(g.id, 99)).toBeNull()
    // An issue that moves is found in its new project only.
    issues.update(gTwo.id, { projectId: h.id })
    expect(issues.getInProject(g.id, gTwo.id)).toBeNull()
    expect(issues.getInProject(h.id, gTwo.id)).toMatchObject({ id: gTwo.id, projectId: h.id })
    expect(issues.listInProject(g.id)).toEqual([gOne])
    issues.delete(hOne.id)
    expect(issues.getInProject(h.id, hOne.id)).toBeNull()
    projects.remove('/work/g')
    expect(issues.listInProject(g.id)).toEqual([])
    expect(issues.getInProject(g.id, gOne.id)).toBeNull()
  })

  it('changes only what it is given', () => {
    const { projects, issues } = start()
    const project = projects.add('/work/alpha').project
    const issue = issues.create(newIssue(project.id, 'Alpha', { description: 'Body' }))!
    clock += 5_000
    const renamed = issues.update(issue.id, { title: ' Beta ' })
    expect(renamed).toEqual({ ...issue, title: 'Beta' })
    expect(issues.update(issue.id, { description: 'New body\n' })).toEqual({
      ...renamed,
      description: 'New body\n',
    })
    expect(issues.update(issue.id, { priority: 1 })).toMatchObject({
      title: 'Beta',
      description: 'New body\n',
      priority: 1,
      status: 'backlog',
      projectId: project.id,
    })
    expect(issues.update(issue.id, {})).toEqual(issues.get(issue.id))
    expect(() => issues.update(issue.id, { title: '  ' })).toThrow('An issue needs a title.')
    expect(issues.get(issue.id)?.title).toBe('Beta')
    expect(issues.update(issue.id + 1, { title: 'Gone' })).toBeNull()
  })

  it('moves an issue to another project or to none, keeping its number and the rest', () => {
    const { projects, issues } = start()
    const g = projects.add('/work/g').project
    const h = projects.add('/work/h').project
    const issue = issues.create(
      newIssue(g.id, 'Move me', { description: 'Body', status: 'todo', priority: 3 }),
    )!
    const moved = issues.update(issue.id, { projectId: h.id })
    expect(moved).toEqual({ ...issue, projectId: h.id })
    const unassigned = issues.update(issue.id, { projectId: null })
    expect(unassigned).toEqual({ ...issue, projectId: null })
    // Left out, the project stays as it is.
    expect(issues.update(issue.id, { title: 'Still none' })?.projectId).toBeNull()
    expect(issues.update(issue.id, { projectId: g.id, status: 'done' })).toMatchObject({
      id: issue.id,
      projectId: g.id,
      status: 'done',
      completedAt: 1_000_000,
    })
    expect(start().issues.get(issue.id)?.projectId).toBe(g.id)
  })

  it('refuses to move an issue to a project not in the list, changing nothing', () => {
    const { projects, issues } = start()
    const g = projects.add('/work/g').project
    const h = projects.add('/work/h').project
    projects.remove('/work/h')
    const issue = issues.create(newIssue(g.id, 'Stay'))!
    expect(() => issues.update(issue.id, { projectId: h.id, title: 'Changed' })).toThrow(
      'The project is not in the list.',
    )
    expect(() => issues.update(issue.id, { projectId: h.id + 1 })).toThrow(
      'The project is not in the list.',
    )
    expect(issues.get(issue.id)).toEqual(issue)
  })

  it('records when an issue last became done or canceled, and forgets it when it is reopened', () => {
    const { projects, issues } = start()
    const project = projects.add('/work/alpha').project
    const issue = issues.create(newIssue(project.id, 'P'))!
    clock = 2_000_000
    expect(issues.update(issue.id, { status: 'in_progress' })?.completedAt).toBeNull()
    expect(issues.update(issue.id, { status: 'done' })?.completedAt).toBe(2_000_000)
    clock = 3_000_000
    // Choosing the status it has changes nothing.
    expect(issues.update(issue.id, { status: 'done' })?.completedAt).toBe(2_000_000)
    expect(issues.update(issue.id, { title: 'Q' })?.completedAt).toBe(2_000_000)
    expect(issues.update(issue.id, { status: 'canceled' })?.completedAt).toBe(3_000_000)
    expect(issues.update(issue.id, { status: 'todo' })?.completedAt).toBeNull()
    clock = 4_000_000
    expect(issues.update(issue.id, { status: 'done' })).toMatchObject({
      status: 'done',
      completedAt: 4_000_000,
      createdAt: 1_000_000,
      title: 'Q',
    })
  })

  it('deletes an issue for good', () => {
    const { projects, issues } = start()
    const project = projects.add('/work/alpha').project
    const doomed = issues.create(newIssue(project.id, 'Doomed'))!
    const kept = issues.create(newIssue(null, 'Kept'))!
    const alsoDoomed = issues.create(newIssue(null, 'Also doomed'))!
    expect(issues.delete(doomed.id)).toBe(true)
    expect(issues.delete(doomed.id)).toBe(false)
    expect(issues.delete(alsoDoomed.id)).toBe(true)
    expect(issues.get(doomed.id)).toBeNull()
    expect(start().issues.list()).toEqual([kept])
  })

  it('keeps the issues of a removed project, which come back with it as they were', () => {
    const { projects, issues } = start()
    const project = projects.add('/work/alpha').project
    const open = issues.create(
      newIssue(project.id, 'Open one', { description: 'a', status: 'todo', priority: 2 }),
    )!
    const done = issues.create(newIssue(project.id, 'Done one', { status: 'done' }))!
    const loose = issues.create(newIssue(null, 'Without a project'))!
    projects.remove('/work/alpha')
    // Out of reach while the project is not in the list; those without a project are not.
    expect(issues.list()).toEqual([loose])
    expect(issues.get(open.id)).toBeNull()
    expect(issues.update(open.id, { status: 'done' })).toBeNull()
    expect(issues.update(open.id, { projectId: null })).toBeNull()
    expect(issues.delete(open.id)).toBe(false)
    expect(issues.get(loose.id)).toEqual(loose)

    expect(projects.add('/work/alpha').project.id).toBe(project.id)
    expect(start().issues.list()).toEqual([open, done, loose])
  })

  it('tells of the issues created, changed and deleted, once that is saved, whoever made it', () => {
    const db = openTestDatabase(file)
    databases.push(db)
    const projects = new ProjectStore(db)
    const issues = new IssueStore(db, () => clock)
    const project = projects.add('/work/alpha').project
    const told: IssueChange[] = []
    issues.on('issues-changed', (change) => told.push(change))

    const alpha = issues.create(newIssue(project.id, 'Alpha'))!
    const [beta, gamma] = issues.createSubIssues(alpha.id, [
      { ...newIssue(null, 'Beta'), blockedBy: [], blocking: [] },
      { ...newIssue(null, 'Gamma'), blockedBy: [], blocking: [] },
    ])!
    const done = issues.update(alpha.id, { status: 'done' })!
    issues.delete(beta!.id)
    expect(told).toEqual([
      { changed: [alpha], deleted: [] },
      { changed: [beta, gamma], deleted: [] },
      { changed: [done], deleted: [] },
      { changed: [], deleted: [beta!.id] },
    ])
    told.length = 0

    // Within a larger change, once all of it is saved: as it is then.
    transaction(db, () => {
      issues.update(gamma!.id, { title: 'Gamma 2' })
      issues.update(gamma!.id, { priority: 1 })
      expect(told).toEqual([])
    })
    expect(told).toEqual([{ changed: [issues.get(gamma!.id)], deleted: [] }])
    told.length = 0

    // Nothing for what was undone, nor for a change refused.
    expect(() =>
      transaction(db, () => {
        issues.create(newIssue(project.id, 'Delta'))
        throw new Error('Undone.')
      }),
    ).toThrow('Undone.')
    expect(() => issues.update(gamma!.id, { title: ' ' })).toThrow('An issue needs a title.')
    expect(issues.update(99, { title: 'Nothing' })).toBeNull()
    expect(issues.delete(99)).toBe(false)
    expect(told).toEqual([])
  })

  it('keeps every issue across starts', () => {
    const first = start()
    const g = first.projects.add('/work/g').project
    const one = first.issues.create(newIssue(g.id, 'First', { description: 'Body one' }))!
    clock += 1_000
    const other = first.issues.create(newIssue(null, 'Other', { priority: 4 }))!
    expect(start().issues.list()).toEqual([one, other])
  })
})

/** The parent of each sub-issue, as [sub-issue, parent], in the order they became sub-issues. */
const pairs = (issues: IssueStore) =>
  issues.subIssues().links.map((link) => [link.issueId, link.parentId])

/** Creates issues with these titles in a project, or in none, and returns their numbers. */
const createAll = (issues: IssueStore, projectId: number | null, titles: string[]) =>
  titles.map((title) => issues.create(newIssue(projectId, title))!.id)

describe('IssueStore sub-issues', () => {
  it('makes issues sub-issues of others, in the order they last became sub-issues, kept across starts', () => {
    const { projects, issues } = start()
    const g = projects.add('/work/g').project
    const [p, q, a, b, c] = createAll(issues, g.id, ['P', 'Q', 'A', 'B', 'C'])
    expect(issues.subIssues()).toEqual({ version: 0, links: [] })
    issues.setParents([
      { issueId: b!, parentId: p! },
      { issueId: a!, parentId: p! },
    ])
    issues.setParents([{ issueId: c!, parentId: q! }])
    expect(pairs(issues)).toEqual([
      [b, p],
      [a, p],
      [c, q],
    ])
    // Given the parent it has, an issue keeps its place; given another, it goes last there.
    issues.setParents([{ issueId: b!, parentId: p! }])
    expect(pairs(issues)).toEqual([
      [b, p],
      [a, p],
      [c, q],
    ])
    issues.setParents([{ issueId: c!, parentId: p! }])
    issues.setParents([{ issueId: b!, parentId: q! }])
    issues.setParents([{ issueId: b!, parentId: p! }])
    expect(pairs(issues)).toEqual([
      [a, p],
      [c, p],
      [b, p],
    ])
    issues.setParents([{ issueId: a!, parentId: null }])
    expect(pairs(start().issues)).toEqual([
      [c, p],
      [b, p],
    ])
  })

  it('keeps an issue under its parent, and its sub-issues under it, whatever their projects and statuses', () => {
    const { projects, issues } = start()
    const g = projects.add('/work/g').project
    const h = projects.add('/work/h').project
    const [p] = createAll(issues, g.id, ['P'])
    const [c] = createAll(issues, h.id, ['C'])
    const [loose] = createAll(issues, null, ['Loose'])
    issues.setParents([
      { issueId: c!, parentId: p! },
      { issueId: loose!, parentId: c! },
    ])
    issues.update(c!, { projectId: null, status: 'done' })
    issues.update(p!, { projectId: h.id, status: 'canceled' })
    issues.update(loose!, { projectId: g.id })
    expect(pairs(issues)).toEqual([
      [c, p],
      [loose, c],
    ])
    // Moving an issue moves its sub-issues with it.
    const [r] = createAll(issues, g.id, ['R'])
    issues.setParents([{ issueId: c!, parentId: r! }])
    expect(pairs(issues)).toEqual([
      [loose, c],
      [c, r],
    ])
    expect(issues.get(c!)).toMatchObject({ status: 'done', projectId: null })
  })

  it('creates an issue as the last sub-issue of a parent, and tells', () => {
    const { projects, issues } = start()
    const g = projects.add('/work/g').project
    const [p, a] = createAll(issues, g.id, ['P', 'A'])
    issues.setParents([{ issueId: a!, parentId: p! }])
    const told: SubIssues[] = []
    issues.on('sub-issues-changed', (subIssues) => told.push(subIssues))
    const created = issues.create(newIssue(null, ' Child ', { status: 'todo', priority: 2 }), p!)
    expect(created).toMatchObject({ id: 3, projectId: null, title: 'Child', priority: 2 })
    expect(pairs(issues)).toEqual([
      [a, p],
      [3, p],
    ])
    expect(told).toEqual([issues.subIssues()])
    expect(told[0]!.version).toBe(2)
  })

  it('refuses to create a sub-issue of a parent that cannot have another, creating nothing and taking no number', () => {
    const { projects, issues } = start()
    const g = projects.add('/work/g').project
    const h = projects.add('/work/h').project
    const chain = createAll(issues, g.id, ['L0', 'L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7', 'L8'])
    issues.setParents(chain.slice(1).map((id, index) => ({ issueId: id, parentId: chain[index]! })))
    expect(() => issues.create(newIssue(g.id, 'L9'), chain[8]!)).toThrow(
      new SubIssueError(
        '#9 is 8 levels below a top-level issue, the deepest an issue can be, so it cannot have sub-issues.',
      ),
    )
    expect(issues.create(newIssue(g.id, 'At level 8'), chain[7]!)?.id).toBe(10)
    const [full] = createAll(issues, g.id, ['Full'])
    const children = createAll(
      issues,
      g.id,
      Array.from({ length: 99 }, (_, index) => `Child ${index}`),
    )
    issues.setParents(children.map((id) => ({ issueId: id, parentId: full! })))
    // The hundredth is of a project removed from the list, and counts all the same.
    const [hidden] = createAll(issues, h.id, ['Hidden'])
    issues.setParents([{ issueId: hidden!, parentId: full! }])
    projects.remove('/work/h')
    const before = issues.subIssues()
    expect(() => issues.create(newIssue(g.id, 'One more'), full!)).toThrow(
      `#${full} has 100 sub-issues, the most an issue can have.`,
    )
    expect(() => issues.create(newIssue(g.id, 'Lost'), hidden!)).toThrow(
      'The parent issue no longer exists.',
    )
    expect(() => issues.create(newIssue(g.id, 'Lost'), 999)).toThrow(
      'The parent issue no longer exists.',
    )
    expect(issues.subIssues()).toEqual(before)
    expect(issues.create(newIssue(g.id, 'Next'))?.id).toBe(hidden! + 1)
  })

  it('refuses an issue below itself, changing nothing', () => {
    const { projects, issues } = start()
    const g = projects.add('/work/g').project
    const [a, b, c] = createAll(issues, g.id, ['A', 'B', 'C'])
    issues.setParents([
      { issueId: b!, parentId: a! },
      { issueId: c!, parentId: b! },
    ])
    const before = issues.subIssues()
    expect(() => issues.setParents([{ issueId: a!, parentId: a! }])).toThrow(
      new SubIssueError('#1 cannot be a sub-issue of itself.'),
    )
    expect(() => issues.setParents([{ issueId: a!, parentId: c! }])).toThrow(
      new SubIssueError('#1 cannot be a sub-issue of #3, which is below it.'),
    )
    expect(() => issues.setParents([{ issueId: a!, parentId: b! }])).toThrow(SubIssueError)
    expect(issues.subIssues()).toEqual(before)
  })

  it('makes all the changes or none, refusing more than 100 sub-issues or an issue below level 8', () => {
    const { projects, issues } = start()
    const g = projects.add('/work/g').project
    const [n, f1, f2, k, k1] = createAll(issues, g.id, ['N', 'F1', 'F2', 'K', 'K1'])
    const children = createAll(
      issues,
      g.id,
      Array.from({ length: 99 }, (_, index) => `Child ${index}`),
    )
    issues.setParents([
      ...children.map((id) => ({ issueId: id, parentId: n! })),
      { issueId: k1!, parentId: k! },
    ])
    const before = issues.subIssues()
    expect(() =>
      issues.setParents([
        { issueId: f1!, parentId: n! },
        { issueId: f2!, parentId: n! },
      ]),
    ).toThrow(new SubIssueError('#1 would have 101 sub-issues, and an issue can have at most 100.'))
    expect(issues.subIssues()).toEqual(before)
    // Taking one away first makes room.
    issues.setParents([
      { issueId: children[0]!, parentId: null },
      { issueId: f1!, parentId: n! },
      { issueId: f2!, parentId: n! },
    ])
    expect(issues.subIssues().links.filter((link) => link.parentId === n)).toHaveLength(100)

    const chain = createAll(issues, g.id, ['L0', 'L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7'])
    issues.setParents(chain.slice(1).map((id, index) => ({ issueId: id, parentId: chain[index]! })))
    const chained = issues.subIssues()
    expect(() => issues.setParents([{ issueId: k!, parentId: chain[7]! }])).toThrow(
      new SubIssueError(
        `#${k} cannot be a sub-issue of #${chain[7]}: #${k1} would then be 9 levels ` +
          'below a top-level issue, and an issue can be at most 8 levels below one.',
      ),
    )
    expect(issues.subIssues()).toEqual(chained)
    issues.setParents([{ issueId: k!, parentId: chain[6]! }])
    expect(issues.subIssues().links.at(-1)).toEqual({ issueId: k, parentId: chain[6] })
  })

  it('refuses the issues it cannot read, changing nothing', () => {
    const { projects, issues } = start()
    const g = projects.add('/work/g').project
    const h = projects.add('/work/h').project
    const [p, a] = createAll(issues, g.id, ['P', 'A'])
    const [hidden] = createAll(issues, h.id, ['Hidden'])
    projects.remove('/work/h')
    for (const changes of [
      [{ issueId: hidden!, parentId: p! }],
      [{ issueId: a!, parentId: hidden! }],
      [{ issueId: hidden!, parentId: null }],
      [
        { issueId: a!, parentId: p! },
        { issueId: 99, parentId: p! },
      ],
    ]) {
      expect(() => issues.setParents(changes)).toThrow('The issue no longer exists.')
    }
    expect(issues.subIssues()).toEqual({ version: 0, links: [] })
  })

  it('names no issue of a removed project when it refuses a change', () => {
    const { projects, issues } = start()
    const g = projects.add('/work/g').project
    const h = projects.add('/work/h').project
    const chain = createAll(issues, g.id, ['L0', 'L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7'])
    issues.setParents(chain.slice(1).map((id, index) => ({ issueId: id, parentId: chain[index]! })))
    const [k] = createAll(issues, g.id, ['K'])
    const [k1] = createAll(issues, h.id, ['K1'])
    issues.setParents([{ issueId: k1!, parentId: k! }])
    projects.remove('/work/h')
    const before = issues.subIssues()
    expect(() => issues.setParents([{ issueId: k!, parentId: chain[7]! }])).toThrow(
      new SubIssueError(
        `#${k} cannot be a sub-issue of #${chain[7]}: an issue below it would then be 9 ` +
          'levels below a top-level issue, and an issue can be at most 8 levels below one.',
      ),
    )
    expect(issues.subIssues()).toEqual(before)
  })

  it('keeps the parents and sub-issues of the issues of a removed project, which come back with it', () => {
    const { projects, issues } = start()
    const g = projects.add('/work/g').project
    const h = projects.add('/work/h').project
    const [p, c1] = createAll(issues, g.id, ['P', 'C1'])
    const [c2, q] = createAll(issues, h.id, ['C2', 'Q'])
    const [r] = createAll(issues, g.id, ['R'])
    issues.setParents([
      { issueId: c1!, parentId: p! },
      { issueId: c2!, parentId: p! },
      { issueId: r!, parentId: q! },
    ])
    const before = issues.subIssues()
    projects.remove('/work/h')
    expect(issues.subIssues()).toEqual(before)
    projects.add('/work/h')
    expect(start().issues.subIssues().links).toEqual(before.links)
  })

  it('makes the sub-issues of a deleted issue top-level issues, those of removed projects too, keeping their own', () => {
    const { projects, issues } = start()
    const g = projects.add('/work/g').project
    const h = projects.add('/work/h').project
    const [p, c1, g1, z] = createAll(issues, g.id, ['P', 'C1', 'G1', 'Z'])
    const [c2] = createAll(issues, h.id, ['C2'])
    issues.setParents([
      { issueId: c1!, parentId: p! },
      { issueId: c2!, parentId: p! },
      { issueId: g1!, parentId: c1! },
    ])
    const told: SubIssues[] = []
    issues.on('sub-issues-changed', (subIssues) => told.push(subIssues))
    // An issue with neither a parent nor sub-issues changes none.
    expect(issues.delete(z!)).toBe(true)
    expect(told).toEqual([])
    projects.remove('/work/h')
    expect(issues.delete(p!)).toBe(true)
    expect(pairs(issues)).toEqual([[g1, c1]])
    expect(told).toEqual([{ version: 2, links: [{ issueId: g1, parentId: c1 }] }])
    // A deleted sub-issue leaves its parent.
    expect(issues.delete(g1!)).toBe(true)
    expect(pairs(issues)).toEqual([])
    expect(told).toHaveLength(2)
  })

  it('tells when the parents change, and only then', () => {
    const { projects, issues } = start()
    const g = projects.add('/work/g').project
    const [p, a] = createAll(issues, g.id, ['P', 'A'])
    const told: SubIssues[] = []
    issues.on('sub-issues-changed', (subIssues) => told.push(subIssues))
    issues.setParents([{ issueId: a!, parentId: null }])
    issues.update(a!, { status: 'done' })
    issues.create(newIssue(g.id, 'Top'))
    expect(told).toEqual([])
    issues.setParents([{ issueId: a!, parentId: p! }])
    issues.setParents([{ issueId: a!, parentId: p! }])
    expect(() => issues.setParents([{ issueId: p!, parentId: a! }])).toThrow(SubIssueError)
    issues.setParents([{ issueId: a!, parentId: null }])
    expect(told.map((subIssues) => subIssues.version)).toEqual([1, 2])
    expect(told.at(-1)).toEqual({ version: 2, links: [] })
  })
})

/** How a reason names one of the issues created together, by its place from 0. */
const itemName = (index: number) => `item ${index + 1}`

/** The dependencies, as [issue, blocked by] pairs, in the order they were made. */
const dependencyPairs = (issues: IssueStore) =>
  issues.dependencies().links.map((link) => [link.issueId, link.blockedById])

describe('IssueStore dependencies', () => {
  it('makes and removes dependencies, in the order they were made, kept across starts', () => {
    const { projects, issues } = start()
    const g = projects.add('/work/g').project
    const h = projects.add('/work/h').project
    const [a, b] = createAll(issues, g.id, ['A', 'B'])
    const [c] = createAll(issues, h.id, ['C'])
    const [d] = createAll(issues, null, ['D'])
    expect(issues.dependencies()).toEqual({ version: 0, links: [] })
    issues.changeRelations({
      addDependencies: [
        { issueId: a!, blockedById: b! },
        { issueId: a!, blockedById: c! },
        { issueId: d!, blockedById: a! },
      ],
    })
    expect(dependencyPairs(issues)).toEqual([
      [a, b],
      [a, c],
      [d, a],
    ])
    issues.changeRelations({ removeDependencies: [{ issueId: a!, blockedById: b! }] })
    expect(dependencyPairs(start().issues)).toEqual([
      [a, c],
      [d, a],
    ])
    // Whatever their projects and statuses become.
    issues.update(a!, { projectId: h.id, status: 'done' })
    issues.update(c!, { projectId: null, status: 'canceled' })
    expect(dependencyPairs(issues)).toEqual([
      [a, c],
      [d, a],
    ])
  })

  it('refuses a dependency there already, or the removal of one not there, changing nothing', () => {
    const { projects, issues } = start()
    const g = projects.add('/work/g').project
    const [a, b, c] = createAll(issues, g.id, ['A', 'B', 'C'])
    issues.changeRelations({ addDependencies: [{ issueId: a!, blockedById: b! }] })
    const before = issues.dependencies()
    expect(() =>
      issues.changeRelations({
        addDependencies: [
          { issueId: c!, blockedById: b! },
          { issueId: a!, blockedById: b! },
        ],
      }),
    ).toThrow(new DependencyError('#1 is blocked by #2 already.'))
    expect(() =>
      issues.changeRelations({ removeDependencies: [{ issueId: b!, blockedById: a! }] }),
    ).toThrow(new DependencyError('#2 is not blocked by #1.'))
    expect(() =>
      issues.changeRelations({ addDependencies: [{ issueId: a!, blockedById: 99 }] }),
    ).toThrow('The issue no longer exists.')
    expect(issues.dependencies()).toEqual(before)
  })

  it('refuses what would break the rules, through the issues of removed projects too, changing nothing', () => {
    const { projects, issues } = start()
    const g = projects.add('/work/g').project
    const h = projects.add('/work/h').project
    const [a, e, s] = createAll(issues, g.id, ['A', 'E', 'S'])
    const [b] = createAll(issues, h.id, ['B'])
    issues.changeRelations({
      addDependencies: [
        { issueId: a!, blockedById: b! },
        { issueId: b!, blockedById: e! },
      ],
    })
    projects.remove('/work/h')
    const before = issues.dependencies()
    expect(() =>
      issues.changeRelations({ addDependencies: [{ issueId: e!, blockedById: a! }] }),
    ).toThrow(
      new DependencyError(
        '#2 cannot be blocked by #1, which waits for it already: #1 is blocked by an ' +
          'issue Hoot does not show, which is blocked by #2.',
      ),
    )
    expect(issues.dependencies()).toEqual(before)
    // Parents count for nothing in the rules: one is given whatever the dependencies.
    issues.setParents([{ issueId: a!, parentId: e! }])
    expect(pairs(issues)).toEqual([[a, e]])
    issues.changeRelations({ addDependencies: [{ issueId: s!, blockedById: a! }] })
    projects.add('/work/h')
    expect(dependencyPairs(issues)).toEqual([
      [a, b],
      [b, e],
      [s, a],
    ])
  })

  it('makes all the changes of parents and dependencies together, or none', () => {
    const { projects, issues } = start()
    const g = projects.add('/work/g').project
    const [a, b, c, d] = createAll(issues, g.id, ['A', 'B', 'C', 'D'])
    issues.changeRelations({ addDependencies: [{ issueId: a!, blockedById: b! }] })
    expect(() =>
      issues.changeRelations({
        parents: [{ issueId: c!, parentId: a! }],
        addDependencies: [{ issueId: a!, blockedById: d! }],
        removeDependencies: [{ issueId: a!, blockedById: b! }],
      }),
    ).not.toThrow()
    expect(() =>
      issues.changeRelations({
        parents: [{ issueId: d!, parentId: c! }],
        addDependencies: [{ issueId: d!, blockedById: a! }],
      }),
    ).toThrow('#4 cannot be blocked by #1, which waits for it already: #1 is blocked by #4.')
    expect(pairs(issues)).toEqual([[c, a]])
    expect(dependencyPairs(issues)).toEqual([[a, d]])
    // An issue can be blocked by an issue above or below it, and block one.
    issues.changeRelations({
      parents: [{ issueId: d!, parentId: c! }],
      addDependencies: [
        { issueId: a!, blockedById: c! },
        { issueId: d!, blockedById: c! },
      ],
    })
    expect(dependencyPairs(issues)).toEqual([
      [a, d],
      [a, c],
      [d, c],
    ])
  })

  it('creates an issue blocked by issues and blocking others, or none when it cannot, taking no number', () => {
    const { projects, issues } = start()
    const g = projects.add('/work/g').project
    const [p, b, k] = createAll(issues, g.id, ['P', 'B', 'K'])
    const created = issues.create(newIssue(g.id, 'N'), null, { blockedBy: [b!], blocking: [k!] })
    expect(dependencyPairs(issues)).toEqual([
      [created!.id, b],
      [k, created!.id],
    ])
    expect(() =>
      issues.create(newIssue(g.id, 'Both'), null, { blockedBy: [k!], blocking: [k!] }),
    ).toThrow(DependencyError)
    expect(pairs(issues)).toEqual([])
    expect(issues.create(newIssue(g.id, 'Next'))!.id).toBe(created!.id + 1)
    // A sub-issue can be blocked by its parent, or block it.
    const under = issues.create(newIssue(g.id, 'Under P'), p!, { blockedBy: [p!] })!
    expect(dependencyPairs(issues).at(-1)).toEqual([under.id, p])
  })

  it('creates sub-issues together, with dependencies among them and on others, or none of them', () => {
    const { projects, issues } = start()
    const g = projects.add('/work/g').project
    const [p, e, c0] = createAll(issues, g.id, ['P', 'E', 'C0'])
    issues.setParents([{ issueId: c0!, parentId: p! }])
    const item = (
      title: string,
      blockedBy: IssueReference[] = [],
      blocking: IssueReference[] = [],
    ) => ({
      ...newIssue(g.id, title),
      blockedBy,
      blocking,
    })
    const created = issues.createSubIssues(p!, [
      item('S1'),
      item('S2', [{ item: 0 }]),
      item('S3', [{ item: 0 }, { item: 1 }, { issueId: e! }]),
    ])!
    const [s1, s2, s3] = created.map((issue) => issue.id)
    expect(pairs(issues)).toEqual([
      [c0, p],
      [s1, p],
      [s2, p],
      [s3, p],
    ])
    expect(dependencyPairs(issues)).toEqual([
      [s2, s1],
      [s3, s1],
      [s3, s2],
      [s3, e],
    ])
    const before = { links: pairs(issues), dependencies: dependencyPairs(issues) }
    for (const [items, message] of [
      [[item('A', [{ item: 1 }]), item('B', [{ item: 0 }])], 'Item 1 cannot be blocked by item 2'],
      [[item('A', [{ item: 0 }])], 'Item 1 cannot be blocked by itself.'],
    ] as const) {
      expect(() => issues.createSubIssues(p!, items, itemName)).toThrow(message)
    }
    expect({ links: pairs(issues), dependencies: dependencyPairs(issues) }).toEqual(before)
    expect(issues.create(newIssue(g.id, 'Next'))!.id).toBe(s3! + 1)
    // Sub-issues created together can block their parent, as a split written back does.
    const blocking = issues.createSubIssues(p!, [item('S4', [], [{ issueId: p! }])])!
    expect(dependencyPairs(issues).at(-1)).toEqual([p, blocking[0]!.id])
  })

  it('drops the dependencies of a deleted issue, both ways and of removed projects too, and tells', () => {
    const { projects, issues } = start()
    const g = projects.add('/work/g').project
    const h = projects.add('/work/h').project
    const [z, y, a, l] = createAll(issues, g.id, ['Z', 'Y', 'A', 'L'])
    const [c] = createAll(issues, h.id, ['C'])
    issues.changeRelations({
      addDependencies: [
        { issueId: a!, blockedById: z! },
        { issueId: c!, blockedById: z! },
        { issueId: z!, blockedById: y! },
        { issueId: a!, blockedById: y! },
      ],
    })
    const told: Dependencies[] = []
    issues.on('dependencies-changed', (dependencies) => told.push(dependencies))
    expect(issues.delete(l!)).toBe(true)
    expect(told).toEqual([])
    projects.remove('/work/h')
    expect(issues.delete(z!)).toBe(true)
    expect(dependencyPairs(issues)).toEqual([[a, y]])
    expect(told).toEqual([{ version: 2, links: [{ issueId: a, blockedById: y }] }])
  })

  it('tells when the dependencies change, and only then', () => {
    const { projects, issues } = start()
    const g = projects.add('/work/g').project
    const [a, b] = createAll(issues, g.id, ['A', 'B'])
    const told: Dependencies[] = []
    issues.on('dependencies-changed', (dependencies) => told.push(dependencies))
    issues.setParents([{ issueId: a!, parentId: b! }])
    issues.create(newIssue(g.id, 'C'))
    issues.update(a!, { status: 'done' })
    expect(told).toEqual([])
    issues.create(newIssue(g.id, 'D'), null, { blocking: [b!] })
    expect(() =>
      issues.changeRelations({ addDependencies: [{ issueId: b!, blockedById: b! }] }),
    ).toThrow(DependencyError)
    issues.changeRelations({ removeDependencies: [{ issueId: b!, blockedById: 4 }] })
    expect(told.map((dependencies) => dependencies.version)).toEqual([1, 2])
    expect(told.at(-1)).toEqual({ version: 2, links: [] })
  })
})
