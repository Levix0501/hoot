import { describe, expect, it } from 'vitest'
import {
  branchUsable,
  canName,
  canQueue,
  draftProject,
  draftsFromChat,
  filledIn,
  keptDrafts,
  NO_DRAFT,
  openNames,
  pathAsCode,
  withDraft,
  type TaskDraft,
} from './task-draft'

const draft = (changes: Partial<TaskDraft> = {}): TaskDraft => ({ ...NO_DRAFT, ...changes })

/** A draft an agent named. */
const named = draft({
  body: 'The coupon field is too narrow.',
  title: 'Widen the coupon field',
  branch: 'fix/coupon-field',
  priority: 3,
  named: { title: 'Widen the coupon field', branch: 'fix/coupon-field', priority: 3 },
})

const NAMES = { title: 'Widen it', branch: 'fix/wider', priority: 2 } as const

describe('openNames', () => {
  it('has an agent fill in what is blank, and what an agent filled in, but nothing the user wrote', () => {
    expect(openNames(draft())).toEqual({ title: true, branch: true, priority: true })
    expect(openNames(draft({ title: ' ', branch: 'fix/mine', priority: 1 }))).toEqual({
      title: true,
      branch: false,
      priority: false,
    })
    expect(openNames(named)).toEqual({ title: true, branch: true, priority: true })
    expect(openNames({ ...named, title: 'Widen the coupon field now' })).toEqual({
      title: false,
      branch: true,
      priority: true,
    })
  })
})

describe('canName', () => {
  it('takes something that says what the task is about, and a title, branch or priority left to give', () => {
    expect(canName(draft())).toBe(false)
    expect(canName(draft({ body: ' \n' }))).toBe(false)
    expect(canName(draft({ body: 'The coupon field is too narrow.' }))).toBe(true)
    // A title of the user's says it too, for the branch and the priority.
    expect(canName(draft({ title: 'Widen it' }))).toBe(true)
    expect(canName(draft({ title: 'Widen it', branch: 'fix/wider' }))).toBe(true)
    expect(canName(draft({ ...NAMES, body: 'Why' }))).toBe(false)
    // A title an agent gave says nothing once what it came from is gone.
    expect(canName({ ...named, body: '' })).toBe(false)
  })
})

describe('filledIn', () => {
  const asked = draft({ body: 'The coupon field is too narrow.' })

  it('fills in what was blank', () => {
    expect(filledIn(asked, asked, NAMES)).toEqual(NAMES)
  })

  it('leaves what the user wrote meanwhile, and what they had written', () => {
    expect(filledIn(asked, { ...asked, title: 'Mine' }, NAMES)).toEqual({
      branch: 'fix/wider',
      priority: 2,
    })
    const typed = { ...asked, branch: 'fix/mine', priority: 1 as const }
    expect(filledIn(typed, typed, NAMES)).toEqual({ title: 'Widen it' })
    // Even where they emptied it meanwhile.
    expect(filledIn(typed, { ...typed, branch: '' }, NAMES)).toEqual({ title: 'Widen it' })
  })

  it('fills in anew what an agent did, but keeps a branch and a priority it gives no other for', () => {
    expect(filledIn(named, named, NAMES)).toEqual(NAMES)
    expect(filledIn(named, named, { title: 'Widen it', branch: null, priority: 0 })).toEqual({
      title: 'Widen it',
    })
  })
})

describe('canQueue', () => {
  it('takes a title, and no branch Git refuses', () => {
    expect(canQueue(draft({ body: 'Why' }))).toBe(false)
    expect(canQueue(draft({ title: ' ' }))).toBe(false)
    expect(canQueue(draft({ title: 'Widen it' }))).toBe(true)
    expect(canQueue(draft({ title: 'Widen it', branch: 'fix/coupon field' }))).toBe(true)
    expect(canQueue(draft({ title: 'Widen it', branch: 'fix/..bad' }))).toBe(false)
  })

  it('takes a blank branch, which Hoot names', () => {
    expect(['', ' ', 'fix/wider', 'feature/ABC-123'].map(branchUsable)).toEqual([
      true,
      true,
      true,
      true,
    ])
    expect(['.lock', 'a..b', '/'].map(branchUsable)).toEqual([false, false, false])
  })
})

describe('draftProject', () => {
  const projects = [{ id: 1 }, { id: 2 }]

  it("is the page's own until another is picked, and again once that one is gone", () => {
    expect(draftProject(1, draft(), projects)).toEqual({ id: 1 })
    expect(draftProject(1, draft({ projectId: 2 }), projects)).toEqual({ id: 2 })
    expect(draftProject(1, draft({ projectId: 3 }), projects)).toEqual({ id: 1 })
    expect(draftProject(3, draft(), projects)).toBeNull()
  })
})

describe('withDraft', () => {
  it("keeps each page's draft, and none of a page that is blank again", () => {
    const one = withDraft({}, 1, draft({ body: 'One' }))
    const both = withDraft(one, 2, draft({ priority: 1 }))
    expect(Object.keys(both)).toEqual(['1', '2'])
    // What an agent filled in once is nothing by itself.
    expect(withDraft(both, 1, draft({ named: named.named }))).toEqual({ 2: draft({ priority: 1 }) })
    expect(one).toEqual({ 1: draft({ body: 'One' }) })
  })
})

describe('keptDrafts', () => {
  it('reads what was kept', () => {
    const kept = {
      namer: 'claude',
      assignee: 'codex',
      drafts: { 1: { ...named, projectId: 2 } },
    }
    expect(keptDrafts(JSON.parse(JSON.stringify(kept)))).toEqual(kept)
  })

  it('takes what is of no use as not there', () => {
    const none = { namer: null, assignee: null, drafts: {} }
    expect(keptDrafts(null)).toEqual(none)
    expect(keptDrafts({ namer: 3, assignee: {}, drafts: [draft({ body: 'One' })] })).toEqual(none)
    expect(
      keptDrafts({ drafts: { 1: { body: 'One', title: 7, priority: 9, projectId: 1.5 }, 2: 'x' } }),
    ).toEqual({ ...none, drafts: { 1: draft({ body: 'One' }) } })
  })
})

describe('pathAsCode', () => {
  it('puts a path as code, whatever backticks it holds', () => {
    expect(pathAsCode('/a/b.pdf')).toBe('`/a/b.pdf`')
    expect(pathAsCode('/a/`b`.pdf')).toBe('`` /a/`b`.pdf ``')
  })
})

describe('draftsFromChat', () => {
  const manual = { title: 'By hand', body: 'Why', priority: 1 }
  const cards = [
    { projectId: 1, title: 'Older', body: 'Older', priority: 2, media: [] },
    {
      projectId: 1,
      title: 'Fix the total',
      body: 'Tax is added twice.',
      priority: 2,
      branch: 'fix/total',
      media: [{ path: '/a/log.txt' }],
    },
    { projectId: null, title: 'Anywhere', body: '', priority: 0, media: [] },
  ]

  it('takes over the task written by hand, in the project it was in', () => {
    expect(draftsFromChat({ projectId: 1, writer: 'codex', manual, cards: [] })).toEqual({
      namer: 'codex',
      assignee: null,
      drafts: { 1: draft(manual as Partial<TaskDraft>) },
    })
  })

  it('takes over the last task the agent wrote for each project, else what was not sent', () => {
    const { drafts } = draftsFromChat({ projectId: 2, cards })
    expect(drafts).toEqual({
      1: draft({
        title: 'Fix the total',
        body: 'Tax is added twice.\n\n`/a/log.txt`',
        branch: 'fix/total',
        priority: 2,
      }),
      2: draft({ title: 'Anywhere' }),
    })
    expect(
      draftsFromChat({ projectId: 3, text: ' Something ', composing: [{ path: '/a/b' }] }).drafts,
    ).toEqual({ 3: draft({ body: 'Something\n\n`/a/b`' }) })
  })

  it('takes over nothing where there is nothing, or no project for it', () => {
    expect(draftsFromChat(undefined)).toEqual({ namer: null, assignee: null, drafts: {} })
    expect(draftsFromChat({ projectId: null, manual, text: 'Something' }).drafts).toEqual({})
    expect(draftsFromChat({ projectId: 1, manual: {}, cards: [], text: '' }).drafts).toEqual({})
  })
})
