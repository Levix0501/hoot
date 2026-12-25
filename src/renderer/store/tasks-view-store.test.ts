import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Issue } from '../../shared/issues'
import type { WorkItem, WorkSections } from './work-items'

const kept = vi.hoisted(() => {
  const stored = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
  })
  return stored
})

const ROOT = '/work/shop'
const OTHER = '/work/docs'
const KEY = 'hoot.tasks.folded'

/** The store as the window has it when it opens, with what was kept then. */
async function opened() {
  vi.resetModules()
  return import('./tasks-view-store')
}

let view: Awaited<ReturnType<typeof opened>>
const state = () => view.useTasksView.getState()

beforeEach(async () => {
  kept.clear()
  view = await opened()
})

/** The work of a list, by the ids of the issues in each of its groups. */
function sections(ids: Partial<Record<keyof WorkSections, number[]>>): WorkSections {
  const items = (group: keyof WorkSections) =>
    (ids[group] ?? []).map((id) => ({ issue: { id } as Issue }) as WorkItem)
  return {
    needsYou: items('needsYou'),
    working: items('working'),
    queued: items('queued'),
    todo: items('todo'),
    completed: items('completed'),
  }
}

describe('what shows beside the list', () => {
  it("is what was picked, on each project's page its own", () => {
    view.showBesideTasks(ROOT, 3)
    view.showBesideTasks(OTHER, 'new')
    expect(state().shown).toEqual({ [ROOT]: 3, [OTHER]: 'new' })
    const work = sections({ needsYou: [1], todo: [3] })
    expect(view.shownBeside(work, state().shown[ROOT])).toBe(3)
    expect(view.shownBeside(work, state().shown[OTHER])).toBe('new')
  })

  it('is the first issue that is not completed until something is picked, else the form', () => {
    const { shownBeside } = view
    const todo = { todo: [4], completed: [5] }
    expect(shownBeside(sections({ needsYou: [1], working: [2], ...todo }), undefined)).toBe(1)
    expect(shownBeside(sections({ working: [2], queued: [3], ...todo }), undefined)).toBe(2)
    expect(shownBeside(sections({ queued: [3], ...todo }), undefined)).toBe(3)
    expect(shownBeside(sections(todo), undefined)).toBe(4)
    expect(shownBeside(sections({ completed: [5] }), undefined)).toBe('new')
  })

  it('stays with an issue wherever it moves in the list, and goes on once it left it', () => {
    const { shownBeside } = view
    expect(shownBeside(sections({ needsYou: [1], completed: [5] }), 5)).toBe(5)
    expect(shownBeside(sections({ needsYou: [1], completed: [5] }), 7)).toBe(1)
  })

  it('goes from the form back to the issue before it, and stays with an issue', () => {
    view.showBesideTasks(ROOT, 3)
    view.leaveTaskForm(ROOT)
    expect(state().shown[ROOT]).toBe(3)
    view.showBesideTasks(ROOT, 'new')
    view.leaveTaskForm(ROOT)
    expect(state().shown[ROOT]).toBe(3)
    view.showBesideTasks(OTHER, 'new')
    view.leaveTaskForm(OTHER)
    expect(state().shown[OTHER]).toBeUndefined()
  })
})

describe('the groups folded', () => {
  it('are what is completed at first, and then as the user left them', async () => {
    expect([...state().folded]).toEqual(['completed'])
    view.foldWorkGroup('todo', true)
    view.foldWorkGroup('completed', false)
    view.foldWorkGroup('completed', false)
    expect([...state().folded]).toEqual(['todo'])
    view = await opened()
    expect([...state().folded]).toEqual(['todo'])
    view.foldWorkGroup('todo', false)
    view = await opened()
    expect([...state().folded]).toEqual([])
  })

  it('are as at first where what was kept is of no use', async () => {
    for (const [stored, folded] of [
      ['{', ['completed']],
      ['{"todo":true}', ['completed']],
      ['["todo","gone",3]', ['todo']],
    ] as const) {
      kept.set(KEY, stored)
      view = await opened()
      expect([...state().folded]).toEqual(folded)
    }
  })
})
