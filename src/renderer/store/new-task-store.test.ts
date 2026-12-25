import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatResult } from '../../shared/issue-chat'
import type { IssueNames, IssueNaming } from '../../shared/issue-naming'
import type { Issue, NewIssue } from '../../shared/issues'
import { draftOn, useNewTask, type QueueLanding } from './new-task-store'
import { projectPage, type Page } from './page-history'
import { projectPageTab } from './pane-layout'
import { NO_DRAFT, type TaskDraft } from './task-draft'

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
      addIssue: vi.fn<(issue: NewIssue) => Promise<Issue | null>>(),
      sendIssueToAgent:
        vi.fn<
          (issueId: number, agentId: string, options: { show(): boolean }) => Promise<boolean>
        >(),
      selectTab: vi.fn<(strip: string, tab: string, focus: boolean) => void>(),
      closeTab: vi.fn<(strip: string, tab: string) => void>(),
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
  chatAgent: (_tools: unknown, _providers: unknown, _settings: unknown, picked: string | null) =>
    [picked, agents.marked, agents.usable[0]?.id].flatMap((wanted) =>
      agents.usable.filter(({ id }) => id === wanted),
    )[0] ?? null,
}))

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
const NEW_TASK = projectPageTab('new-task')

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

/** The task of page 1 being started, with its agent, which starts once told to. */
async function starting() {
  store().edit(1, { body: BODY, title: 'Widen it', projectId: 2 })
  const sent = Promise.withResolvers<boolean>()
  app.sendIssueToAgent.mockReturnValueOnce(sent.promise)
  const done = store().start(1)
  await vi.waitFor(() => expect(app.sendIssueToAgent).toHaveBeenCalled())
  return { started: sent.resolve, done }
}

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
  app.currentPage = projectPage(HOME, 'new-task')
  useNewTask.setState({ namer: null, assignee: null, drafts: {}, naming: {}, leaving: {} })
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
  it('makes it an issue of its project, queues it and starts its page over', async () => {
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
    expect(landed.mock.lastCall![0]).toMatchObject({ id: 7, projectRoot: '/work/docs' })
    expect(enqueue.mock.calls).toEqual([[7, queued('claude')]])
    expect(store()).toMatchObject({ drafts: {}, leaving: {} })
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
  })

  it('shows it as it was until it lands, whatever its page still hands on', async () => {
    store().edit(1, { body: BODY, title: 'Widen it' })
    const landing = Promise.withResolvers<() => void>()
    expect(await store().queue(1, (_issue, commit) => landing.resolve(commit))).toBe(true)
    store().edit(1, { body: 'Too late' })
    expect(draftOn(store(), 1)).toMatchObject({ body: BODY, title: 'Widen it' })
    expect(store().leaving[1]?.starting).toBe(false)
    ;(await landing.promise)()
    expect(draftOn(store(), 1)).toEqual(NO_DRAFT)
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
    expect(store().leaving).toEqual({})
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('hands a task on once, however often it is asked to meanwhile', async () => {
    store().edit(1, { title: 'Widen it' })
    const handed = await Promise.all([
      store().queue(1, land),
      store().queue(1, land),
      store().start(1),
    ])
    expect(handed).toEqual([true, false, false])
    expect(app.addIssue).toHaveBeenCalledTimes(1)
    expect(app.sendIssueToAgent).not.toHaveBeenCalled()
  })
})

describe('starting a task', () => {
  it('starts its agent on the issue it becomes, its page showing it until then', async () => {
    store().setAssignee('codex')
    const { started, done } = await starting()
    // In the queue until its agent has it.
    expect(enqueue.mock.calls).toEqual([[7, queued('codex')]])
    expect(app.sendIssueToAgent.mock.lastCall!.slice(0, 2)).toEqual([7, 'codex'])
    store().edit(1, { body: 'Too late' })
    expect(draftOn(store(), 1)).toMatchObject({ body: BODY, title: 'Widen it' })
    expect(store()).toMatchObject({ drafts: {}, leaving: { 1: { starting: true } } })
    started(true)
    expect(await done).toBe(true)
    expect(app.closeTab.mock.calls).toEqual([[HOME, NEW_TASK]])
    expect(app.selectTab).not.toHaveBeenCalled()
    expect(store()).toMatchObject({ drafts: {}, leaving: {} })
  })

  it('shows its session unless the user has gone to another page', async () => {
    const { started, done } = await starting()
    const { show } = app.sendIssueToAgent.mock.lastCall![2]
    expect(show()).toBe(true)
    app.currentPage = projectPage(HOME, 'tasks')
    expect(show()).toBe(false)
    app.currentPage = projectPage('/work/docs', 'new-task')
    expect(show()).toBe(false)
    started(true)
    await done
    expect(app.closeTab).toHaveBeenCalledTimes(1)
  })

  it('shows it in the queue where its agent does not start, unless the user has gone', async () => {
    const first = await starting()
    first.started(false)
    expect(await first.done).toBe(false)
    expect(app.selectTab.mock.calls).toEqual([['/work/docs', projectPageTab('tasks'), false]])
    expect(app.closeTab.mock.calls).toEqual([[HOME, NEW_TASK]])
    expect(store()).toMatchObject({ drafts: {}, leaving: {} })
    const second = await starting()
    app.currentPage = null
    second.started(false)
    await second.done
    expect(app.selectTab).toHaveBeenCalledTimes(1)
    expect(app.closeTab).toHaveBeenCalledTimes(2)
  })

  it('keeps what cannot be started', async () => {
    store().edit(1, { body: BODY })
    expect(await store().start(1)).toBe(false)
    store().edit(1, { title: 'Widen it' })
    agents.usable = []
    expect(await store().start(1)).toBe(false)
    expect(setUpAgent).toHaveBeenCalledTimes(1)
    agents.usable = [{ id: 'claude' }]
    app.addIssue.mockResolvedValueOnce(null)
    expect(await store().start(1)).toBe(false)
    expect(draftOf(1)).toMatchObject({ title: 'Widen it', body: BODY })
    expect(store().leaving).toEqual({})
    expect(app.sendIssueToAgent).not.toHaveBeenCalled()
    expect(app.closeTab).not.toHaveBeenCalled()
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
