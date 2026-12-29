import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatResult } from '../../shared/issue-chat'
import type { IssueNames, IssueNaming } from '../../shared/issue-naming'
import type { Issue, NewIssue } from '../../shared/issues'
import { draftOn, useNewTask, type QueueLanding } from './new-task-store'
import { projectPage, type Page } from './page-history'
import { NO_DRAFT, type TaskDraft } from './task-draft'
import { showBesideTasks, useTasksView, type ShownTask } from './tasks-view-store'

const { kept, api, toast, app, agents, enqueue, setUpAgent } = vi.hoisted(() => {
  const stored = new Map<string, string>()
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
  })
  return {
    kept: stored,
    api: {
      nameIssue: vi.fn<(naming: IssueNaming) => Promise<ChatResult<IssueNames | null>>>(),
      stopNamingIssue: vi.fn<(run: string) => void>(),
      tidyIssueMedia: vi.fn<(names: string[]) => void>(),
    },
    toast: { error: vi.fn<(title: string, options?: { description?: string }) => void>() },
    app: {
      projects: [
        { id: 1, root: '/work/storefront', name: 'storefront' },
        { id: 2, root: '/work/docs', name: 'docs' },
      ],
      currentPage: null as Page | null,
      issues: [] as Issue[],
      addIssue: vi.fn<(issue: NewIssue) => Promise<Issue | null>>(),
      sendIssueToAgent:
        vi.fn<(issueId: number, agentId: string, options: { show: boolean }) => Promise<boolean>>(),
    },
    agents: { checking: false, usable: [] as { id: string }[], marked: null as string | null },
    enqueue: vi.fn<(issueId: number, agent: unknown) => void>(),
    setUpAgent: vi.fn<(failure: string) => void>(),
  }
})
vi.mock('../lib/api', () => ({ api }))
vi.mock('../lib/toast', () => ({ toast }))
vi.mock('../lib/agent-choices', () => ({ setUpAgent, queuedAgent: (id: string) => queued(id) }))
vi.mock('./app-store', () => ({ useAppStore: { getState: () => app } }))
vi.mock('./work-queue-store', () => ({ useWorkQueue: { getState: () => ({ enqueue }) } }))
vi.mock('../../shared/chats', () => ({
  agentsChecking: () => agents.checking,
  chatAgent: (...given: unknown[]) => agentAmong(agents.usable, given[3]),
  // DeepSeek Harness's agents name nothing.
  namingAgent: (...given: unknown[]) =>
    agentAmong(
      agents.usable.filter(({ id }) => id !== 'deepseek'),
      given[3],
    ),
}))

/** The agent used among some: the one picked, else the default one, else the first. */
const agentAmong = (usable: { id: string }[], picked: unknown) =>
  [picked, agents.marked, usable[0]?.id].flatMap((wanted) =>
    usable.filter(({ id }) => id === wanted),
  )[0] ?? null

const NAMES: IssueNames = {
  title: 'Widen the coupon field',
  priority: 3,
  branch: 'fix/coupon-field',
}
const named = (value: IssueNames | null): ChatResult<IssueNames | null> => ({ ok: true, value })
const BODY = 'The coupon field is too narrow.'
/** An agent as an issue is queued for it. */
const queued = (id: string) => ({ id, name: `The ${id}`, harness: 'claude', providerId: 'own' })
const HOME = '/work/storefront'
const DOCS = '/work/docs'

const store = () => useNewTask.getState()
const draftOf = (pageId: number): TaskDraft => store().drafts[pageId] ?? NO_DRAFT
/** What is kept for the next time Hoot opens. */
const keptState = () =>
  JSON.parse(kept.get('hoot.new-task') ?? '{}') as {
    assignee?: string | null
    drafts?: Record<number, TaskDraft>
  }
/** The drafts as they are kept for the next time Hoot opens. */
const keptDrafts = () => keptState().drafts

/** An agent asked to name the draft of page 1, which answers once told to. */
function asked() {
  const answer = Promise.withResolvers<ChatResult<IssueNames | null>>()
  api.nameIssue.mockReturnValueOnce(answer.promise)
  return { answer: answer.resolve, done: store().name(1) }
}

/** Starts the draft of page 1, as its form does. */
const start = () => store().start(1, HOME)

/** What the Tasks pages show beside their list. */
const beside = () => useTasksView.getState().shown

/** A project's Tasks page, in the row of its own folder, or in that of a worktree. */
const tasksOf = (projectRoot: string, worktreePath: string | null = null): Page =>
  projectPage({ projectRoot, worktreePath }, 'tasks')

/** Lands a task in the queue at once, as where motion is reduced. */
const land: QueueLanding = (_issue, commit) => commit()

beforeEach(() => {
  vi.resetAllMocks()
  app.addIssue.mockImplementation(async (issue) => ({ id: 7, ...issue }) as unknown as Issue)
  Object.assign(agents, {
    checking: false,
    usable: [{ id: 'claude' }, { id: 'codex' }],
    marked: null,
  })
  Object.assign(app, { currentPage: tasksOf(HOME), issues: [] })
  useTasksView.setState({ shown: 'new', lastIssue: undefined })
  useNewTask.setState({
    namer: null,
    assignee: null,
    drafts: {},
    naming: {},
    leaving: {},
    handedOn: {},
    issuesMeanwhile: null,
  })
})

describe('naming a task', () => {
  it('asks an agent with what was written, and fills in what it names', async () => {
    store().edit(1, { body: BODY })
    const { answer, done } = asked()
    const [naming] = api.nameIssue.mock.lastCall!
    expect(naming).toEqual({
      run: expect.any(String) as string,
      agentId: 'claude',
      projectId: 1,
      title: '',
      description: BODY,
    })
    expect(store().naming).toEqual({
      1: { id: naming.run, title: true, branch: true, priority: true },
    })
    answer(named(NAMES))
    await done
    expect(store().naming).toEqual({})
    expect(draftOf(1)).toEqual({ ...NO_DRAFT, ...NAMES, body: BODY, named: NAMES })
  })

  it('gives the title and the project the user picked, and leaves what they typed, meanwhile too', async () => {
    store().edit(1, { body: BODY, title: ' Mine ', projectId: 2 })
    const { answer, done } = asked()
    expect(api.nameIssue.mock.lastCall![0]).toMatchObject({ title: 'Mine', projectId: 2 })
    expect(store().naming[1]).toMatchObject({ title: false, branch: true })
    store().edit(1, { branch: 'fix/mine', body: `${BODY} Always.` })
    answer(named(NAMES))
    await done
    expect(draftOf(1)).toMatchObject({
      title: ' Mine ',
      branch: 'fix/mine',
      priority: 3,
      body: `${BODY} Always.`,
    })
  })

  it('names anew what an agent named, and nothing once the user wrote it all', async () => {
    store().edit(1, { body: BODY })
    api.nameIssue.mockResolvedValueOnce(named(NAMES))
    await store().name(1)
    api.nameIssue.mockResolvedValueOnce(named({ title: 'Widen it', priority: 0, branch: null }))
    await store().name(1)
    expect(api.nameIssue.mock.lastCall![0].title).toBe('')
    expect(draftOf(1)).toMatchObject({ title: 'Widen it', branch: 'fix/coupon-field', priority: 3 })
    // The priority alone is left to it.
    store().edit(1, { title: 'Mine', branch: 'fix/mine' })
    const { answer, done } = asked()
    expect(store().naming[1]).toMatchObject({ title: false, branch: false, priority: true })
    answer(named({ ...NAMES, priority: 1 }))
    await done
    expect(draftOf(1)).toMatchObject({ title: 'Mine', branch: 'fix/mine', priority: 1 })
    store().edit(1, { priority: 4 })
    await store().name(1)
    await store().name(2)
    expect(api.nameIssue).toHaveBeenCalledTimes(3)
  })

  it('asks the agent picked while it can, else the default one', async () => {
    store().edit(1, { body: BODY })
    const askedOf = async () => {
      api.nameIssue.mockResolvedValueOnce(named(null))
      await store().name(1)
      return api.nameIssue.mock.lastCall![0].agentId
    }
    agents.marked = 'codex'
    expect(await askedOf()).toBe('codex')
    store().setNamer('claude')
    expect(await askedOf()).toBe('claude')
    agents.usable = [{ id: 'codex' }]
    expect(await askedOf()).toBe('codex')
    // One that names no tasks can still be the default for sessions.
    agents.usable = [{ id: 'deepseek' }, { id: 'codex' }]
    agents.marked = 'deepseek'
    expect(await askedOf()).toBe('codex')
  })

  it('leads to setting an agent up where none can, once Hoot knows its agents', async () => {
    store().edit(1, { body: BODY })
    agents.usable = []
    agents.checking = true
    await store().name(1)
    expect(setUpAgent).not.toHaveBeenCalled()
    agents.checking = false
    await store().name(1)
    expect(setUpAgent).toHaveBeenCalledTimes(1)
    expect(api.nameIssue).not.toHaveBeenCalled()
  })

  it('says why an agent could not, and leaves the task as it was', async () => {
    store().edit(1, { body: BODY })
    api.nameIssue.mockResolvedValueOnce({ ok: false, message: 'API Error: 401' })
    await store().name(1)
    api.nameIssue.mockRejectedValueOnce(new Error('gone'))
    await store().name(1)
    expect(toast.error.mock.calls.map(([, options]) => options?.description)).toEqual([
      'API Error: 401',
      'Error: gone',
    ])
    expect(draftOf(1)).toEqual({ ...NO_DRAFT, body: BODY })
    expect(store().naming).toEqual({})
  })

  it('stops the agent, whatever it still answers, and can ask again at once', async () => {
    store().edit(1, { body: BODY })
    const first = asked()
    await store().name(1)
    expect(api.nameIssue).toHaveBeenCalledTimes(1)
    const { run } = api.nameIssue.mock.lastCall![0]
    store().stopNaming(1)
    expect(api.stopNamingIssue.mock.calls).toEqual([[run]])
    const second = asked()
    first.answer(named({ ...NAMES, title: 'Too late' }))
    await first.done
    expect(draftOf(1).title).toBe('')
    expect(store().naming[1]).toBeDefined()
    second.answer(named(NAMES))
    await second.done
    expect(draftOf(1).title).toBe(NAMES.title)
    store().stopNaming(1)
    expect(api.stopNamingIssue).toHaveBeenCalledTimes(1)
  })
})

describe('queueing a task', () => {
  it('makes it an issue of its project, queues it and starts its form over', async () => {
    store().edit(1, {
      body: BODY,
      title: ' Widen it ',
      branch: ' feature/ABC 123 ',
      priority: 2,
      projectId: 2,
    })
    const landed = vi.fn<QueueLanding>(land)
    expect(await store().queue(1, landed)).toBe(true)
    expect(app.addIssue.mock.calls).toEqual([
      [
        {
          projectId: 2,
          title: 'Widen it',
          description: BODY,
          status: 'todo',
          priority: 2,
          branch: 'feature/ABC-123',
        },
      ],
    ])
    expect(landed.mock.lastCall![0]).toBe(7)
    expect(enqueue.mock.calls).toEqual([[7, queued('claude')]])
    expect(store()).toMatchObject({ drafts: {}, leaving: {}, handedOn: { 1: 1 } })
  })

  it('queues it for the agent picked while it can work, else the default one', async () => {
    const queuedFor = async () => {
      store().edit(1, { title: 'Widen it' })
      await store().queue(1, land)
      return enqueue.mock.lastCall![1]
    }
    agents.marked = 'codex'
    expect(await queuedFor()).toEqual(queued('codex'))
    store().setAssignee('claude')
    expect(await queuedFor()).toEqual(queued('claude'))
    agents.usable = [{ id: 'codex' }]
    expect(await queuedFor()).toEqual(queued('codex'))
    agents.usable = [{ id: 'deepseek' }]
    expect(await queuedFor()).toEqual(queued('deepseek'))
  })

  it('shows it as it was, in its form alone, until it lands, whatever that still hands on', async () => {
    store().edit(1, { body: BODY, title: 'Widen it' })
    const landing = Promise.withResolvers<() => void>()
    expect(await store().queue(1, (_issue, commit) => landing.resolve(commit))).toBe(true)
    store().edit(1, { body: 'Too late' })
    expect(draftOn(store(), 1)).toMatchObject({ body: BODY, title: 'Widen it' })
    expect(store().handedOn).toEqual({})
    ;(await landing.promise)()
    expect(draftOn(store(), 1)).toEqual(NO_DRAFT)
    expect(store().handedOn).toEqual({ 1: 1 })
  })

  it('has the list show the issues there were before it, until it lands or starts', async () => {
    const before = [{ id: 3 }] as Issue[]
    const meanwhile = () => store().issuesMeanwhile
    // Listed before the window hears that it was made.
    app.addIssue.mockImplementation(async (issue) => {
      const made = { id: 7, ...issue } as unknown as Issue
      app.issues = [...app.issues, made]
      expect(meanwhile()).toBe(before)
      return made
    })
    app.issues = before
    store().edit(1, { title: 'Widen it' })
    await store().queue(1, (_issue, commit) => {
      expect(meanwhile()).toBe(before)
      commit()
    })
    expect(meanwhile()).toBeNull()
    app.issues = before
    store().edit(1, { title: 'Widen it' })
    app.sendIssueToAgent.mockImplementationOnce(async () => {
      expect(meanwhile()).toBeNull()
      return true
    })
    expect(await start()).toBe(true)
    expect(app.addIssue).toHaveBeenCalledTimes(2)
    // And with what could not be made one.
    app.addIssue.mockResolvedValueOnce(null)
    store().edit(1, { title: 'Widen it' })
    expect(await store().queue(1, land)).toBe(false)
    expect(meanwhile()).toBeNull()
  })

  it('leaves the branch to Hoot where it is blank, and stops the agent at work on it', async () => {
    store().edit(1, { body: BODY, title: 'Widen it' })
    const { answer, done } = asked()
    await store().queue(1, land)
    expect(app.addIssue.mock.lastCall![0].branch).toBeNull()
    expect(api.stopNamingIssue).toHaveBeenCalledTimes(1)
    answer(named(NAMES))
    await done
    expect(store().drafts).toEqual({})
  })

  it('keeps what cannot be queued, or was not', async () => {
    store().edit(1, { body: BODY })
    expect(await store().queue(1, land)).toBe(false)
    store().edit(1, { title: 'Widen it', branch: 'fix/..bad' })
    expect(await store().queue(1, land)).toBe(false)
    store().edit(1, { branch: '' })
    agents.checking = true
    expect(await store().queue(1, land)).toBe(false)
    expect(setUpAgent).not.toHaveBeenCalled()
    Object.assign(agents, { checking: false, usable: [] })
    expect(await store().queue(1, land)).toBe(false)
    expect(setUpAgent).toHaveBeenCalledTimes(1)
    expect(app.addIssue).not.toHaveBeenCalled()
    agents.usable = [{ id: 'claude' }]
    app.addIssue.mockResolvedValueOnce(null)
    expect(await store().queue(1, land)).toBe(false)
    expect(draftOf(1)).toMatchObject({ title: 'Widen it', body: BODY })
    expect(store()).toMatchObject({ leaving: {}, handedOn: {} })
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('hands a task on once, however often it is asked to meanwhile', async () => {
    store().edit(1, { title: 'Widen it' })
    const handed = await Promise.all([store().queue(1, land), store().queue(1, land), start()])
    expect(handed).toEqual([true, false, false])
    expect(app.addIssue).toHaveBeenCalledTimes(1)
    expect(app.sendIssueToAgent).not.toHaveBeenCalled()
  })
})

describe('starting a task', () => {
  it('starts its agent on the issue it becomes, which takes the place of its form at once', async () => {
    store().setAssignee('codex')
    store().edit(1, { body: BODY, title: 'Widen it' })
    const sent = Promise.withResolvers<boolean>()
    app.sendIssueToAgent.mockReturnValueOnce(sent.promise)
    const done = start()
    await vi.waitFor(() => expect(app.sendIssueToAgent).toHaveBeenCalled())
    // In the queue until its agent has it.
    expect(enqueue.mock.calls).toEqual([[7, queued('codex')]])
    expect(app.sendIssueToAgent.mock.calls).toEqual([[7, 'codex', { show: false }]])
    expect(beside()).toBe(7)
    expect(store()).toMatchObject({ drafts: {}, leaving: {}, handedOn: { 1: 1 } })
    sent.resolve(true)
    expect(await done).toBe(true)
  })

  it('has the issue take the place of the form in the row of a worktree too', async () => {
    app.currentPage = tasksOf(HOME, '/worktrees/storefront/x')
    store().edit(1, { title: 'Widen it' })
    await start()
    expect(beside()).toBe(7)
  })

  it('has the issue take the place of the form for another project too', async () => {
    store().edit(1, { title: 'Widen it', projectId: 2 })
    await start()
    expect(app.addIssue.mock.lastCall![0].projectId).toBe(2)
    expect(beside()).toBe(7)
  })

  it("starts one for a project picked on another computer's page, which has none of its own", async () => {
    const [far, root] = [2 ** 32 + 1, 'hoot-remote://mini/work/api']
    app.currentPage = tasksOf(root)
    store().edit(far, { title: 'Widen it' })
    expect(await store().start(far, root)).toBe(false)
    expect(app.addIssue).not.toHaveBeenCalled()
    store().edit(far, { projectId: 2 })
    app.sendIssueToAgent.mockResolvedValueOnce(true)
    expect(await store().start(far, root)).toBe(true)
    expect(app.addIssue.mock.lastCall![0].projectId).toBe(2)
    expect(beside()).toBe(7)
    expect(store().drafts).toEqual({})
  })

  it('leaves the user where they went meanwhile, with its agent started', async () => {
    const elsewhere: [() => void, ShownTask][] = [
      [() => (app.currentPage = null), 'new'],
      // The form there is that project's.
      [() => (app.currentPage = tasksOf(DOCS)), 'new'],
      [() => showBesideTasks(3), 3],
    ]
    for (const [go, shown] of elsewhere) {
      app.currentPage = tasksOf(HOME)
      showBesideTasks('new')
      store().edit(1, { title: 'Widen it' })
      const done = start()
      go()
      await done
      expect(beside()).toBe(shown)
    }
    expect(app.sendIssueToAgent).toHaveBeenCalledTimes(3)
  })

  it('says whether its agent started, the issue showing in the queue where not', async () => {
    store().edit(1, { title: 'Widen it' })
    app.sendIssueToAgent.mockResolvedValueOnce(false)
    expect(await start()).toBe(false)
    expect(beside()).toBe(7)
    expect(enqueue).toHaveBeenCalledTimes(1)
    expect(store()).toMatchObject({ drafts: {}, leaving: {} })
  })

  it('keeps what cannot be started', async () => {
    store().edit(1, { body: BODY })
    expect(await start()).toBe(false)
    store().edit(1, { title: 'Widen it' })
    agents.usable = []
    expect(await start()).toBe(false)
    expect(setUpAgent).toHaveBeenCalledTimes(1)
    agents.usable = [{ id: 'claude' }]
    app.addIssue.mockResolvedValueOnce(null)
    expect(await start()).toBe(false)
    expect(draftOf(1)).toMatchObject({ title: 'Widen it', body: BODY })
    expect(store().leaving).toEqual({})
    expect(app.sendIssueToAgent).not.toHaveBeenCalled()
    expect(beside()).toBe('new')
  })
})

describe('what was written', () => {
  // Last, as the window stays gone.
  it('is kept a moment after it changed, and at once as the window goes, to the last letter', () => {
    vi.useFakeTimers()
    try {
      store().edit(1, { body: 'The' })
      expect(keptDrafts()?.[1]?.body).toBeUndefined()
      vi.advanceTimersByTime(300)
      expect(keptDrafts()?.[1]?.body).toBe('The')
      store().edit(1, { title: 'Widen it' })
      store().setAssignee('codex')
      window.dispatchEvent(new Event('pagehide'))
      expect(keptDrafts()?.[1]?.title).toBe('Widen it')
      expect(keptState().assignee).toBe('codex')
      // As the editor hands it on only then.
      store().edit(1, { body: BODY })
      expect(keptDrafts()?.[1]).toMatchObject({ title: 'Widen it', body: BODY })
    } finally {
      vi.useRealTimers()
    }
  })
})
