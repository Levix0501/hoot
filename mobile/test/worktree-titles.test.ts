import { describe, expect, it } from 'vitest'
import type { Issue } from '../../src/shared/issues'
import type { RemoteProject, Worktree } from '../src/remote/host'
import { projectPlaces, whereOf } from '../src/state/selectors'
import type { ComputerView, SessionView } from '../src/state/store'

const project: RemoteProject = { id: 3, root: '/work/storefront', name: 'storefront' }

function worktree(folder: string, changes: Partial<Worktree> = {}): Worktree {
  return {
    path: `/home/.hoot/worktrees/storefront/${folder}`,
    branch: folder,
    displayName: folder,
    name: null,
    issueId: null,
    createdAt: 0,
    missing: false,
    ...changes,
  }
}

function issue(id: number, projectId: number | null, title: string): Issue {
  return {
    id,
    projectId,
    title,
    description: '',
    status: 'todo',
    priority: 0,
    createdAt: 0,
    completedAt: null,
    branch: null,
  }
}

const ofIssue = worktree('fix-payment', {
  branch: 'fix/payment',
  displayName: 'fix/payment',
  issueId: 12,
  createdAt: 4,
})
const named = worktree('feature-x', { name: 'Feature X', createdAt: 3 })
const plain = worktree('hotfix', { createdAt: 2 })
const ofOther = worktree('fix-search', { issueId: 13, createdAt: 1 })

/** What the computer listed: a project with those worktrees, and its issues unless `null`. */
function view(issues: Issue[] | null): ComputerView {
  return {
    projects: [project],
    sessions: {},
    worktrees: { [project.root]: [ofIssue, named, plain, ofOther] },
    projectFolders: {},
    issues,
  } as unknown as ComputerView
}

const issues = [
  issue(12, 3, 'Fix the payment amount when coupons stack'),
  issue(13, 4, 'Speed up the search of another project'),
]

/** A session of the project, in a worktree. */
const sessionIn = (path: string) =>
  ({
    info: { chatId: null, projectRoot: project.root, worktreePath: path },
  }) as unknown as SessionView

describe("worktrees' names on the phone", () => {
  it("name a worktree of an issue after the issue's title, in the list and in where a session runs", () => {
    const [places] = projectPlaces(view(issues))
    expect(places!.places.map((place) => [place.name, place.branch])).toEqual([
      ['storefront', ''],
      ['Fix the payment amount when coupons stack', 'fix/payment'],
      ['Feature X', 'feature-x'],
      ['hotfix', 'hotfix'],
      ['fix-search', 'fix-search'],
    ])
    expect(whereOf(view(issues), sessionIn(ofIssue.path))).toBe(
      'storefront › Fix the payment amount when coupons stack',
    )
    expect(whereOf(view(issues), sessionIn(named.path))).toBe('storefront › Feature X')
  })

  it('name it after its branch until the issues are listed', () => {
    expect(projectPlaces(view(null))[0]!.places[1]!.name).toBe('fix/payment')
    expect(whereOf(view(null), sessionIn(ofIssue.path))).toBe('storefront › fix/payment')
  })
})
