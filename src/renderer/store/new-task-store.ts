import { create } from 'zustand'
import { agentsChecking, chatAgent } from '../../shared/chats'
import { messages } from '../../shared/i18n/messages'
import { issueMediaNames } from '../../shared/issue-media'
import { typedIssueBranch } from '../../shared/issue-worktrees'
import type { Agent } from '../../shared/providers'
import { queuedAgent, setUpAgent } from '../lib/agent-choices'
import { api } from '../lib/api'
import { toast } from '../lib/toast'
import { useAppStore } from './app-store'
import { projectPage, samePage } from './page-history'
import { projectPageTab } from './pane-layout'
import {
  canName,
  canQueue,
  draftProject,
  draftsFromChat,
  filledIn,
  keptDrafts,
  NO_DRAFT,
  openNames,
  withDraft,
  type DraftNames,
  type KeptDrafts,
  type TaskDraft,
} from './task-draft'
import { useWorkQueue, type QueuedAgent } from './work-queue-store'

/**
 * What is being written on the New task pages, a draft on each project's
 * (see `TaskDraft`), which agents name, running in Hoot's main process (see
 * `IssueNaming`). A draft becomes one of Hoot's issues as it is added to the
 * queue (see `useWorkQueue`), or as an agent is started on it, and is kept
 * until then, for the next time Hoot opens too.
 */

/** An agent at work on a draft: the id it is stopped by, and which fields it is to fill in. */
export interface NamingRun extends Readonly<Record<keyof DraftNames, boolean>> {
  id: string
}

/** A task handed on from its page, which shows it as it was until the window shows where it went. */
export interface Leaving {
  draft: TaskDraft
  /** Whether an agent is being started on it, rather than it going to wait in the queue. */
  starting: boolean
}

/**
 * What lands an issue added to the queue there: applies `commit`, which
 * empties its page and lists it in the queue, as the window shows that.
 */
export type QueueLanding = (issue: { id: number; projectRoot: string }, commit: () => void) => void

export interface NewTaskState extends KeptDrafts {
  /** The agents at work, by the ids of the projects whose pages they name the drafts of. */
  naming: Readonly<Record<number, NamingRun>>
  /** The tasks being handed on, by the ids of the projects whose pages they are on. */
  leaving: Readonly<Record<number, Leaving>>

  setNamer(id: string): void
  setAssignee(id: string): void
  /** Changes the draft on the page of the project `pageId`, until it is handed on. */
  edit(pageId: number, changes: Partial<Omit<TaskDraft, 'named'>>): void
  /**
   * Has an agent name the draft on a page by what was written: it fills in
   * what is open to it (see `openNames`). A toast says why it could not.
   */
  name(pageId: number): Promise<void>
  /** Stops the agent at work on a page, which fills in nothing then. */
  stopNaming(pageId: number): void
  /**
   * Adds the draft on a page to the queue for the agent picked: it becomes an
   * issue of its project, to do, and the page starts over blank as `land`
   * lists it in the queue. `false` where it was not added.
   */
  queue(pageId: number, land: QueueLanding): Promise<boolean>
  /**
   * Starts the agent picked on the draft on a page, as an issue of its
   * project: the page closes as its session shows, which it does not once the
   * user has gone to another page. `false` where the agent was not started,
   * which a toast says why: the issue, once it is one, then waits in the
   * queue, which shows.
   */
  start(pageId: number): Promise<boolean>
}

const KEPT_KEY = 'hoot.new-task'

/** The key of the page tasks were written on before this one (see `draftsFromChat`). */
const CHAT_KEY = 'hoot.all-work.chat'

/** What is kept under a key; `undefined` for nothing, and for nothing usable. */
function readKey(key: string): unknown {
  try {
    const kept = localStorage.getItem(key)
    return kept === null ? undefined : (JSON.parse(kept) as unknown)
  } catch {
    return undefined
  }
}

function readKept(): KeptDrafts {
  const kept = readKey(KEPT_KEY)
  return kept === undefined ? draftsFromChat(readKey(CHAT_KEY)) : keptDrafts(kept)
}

function keep({ namer, assignee, drafts }: KeptDrafts): void {
  try {
    localStorage.setItem(KEPT_KEY, JSON.stringify({ namer, assignee, drafts } satisfies KeptDrafts))
  } catch {
    // Keeping it is a convenience.
  }
}

/**
 * The agent used where the one picked is `picked`, by its id (see
 * `chatAgent`); `null` before Hoot knows its agents, and without any, when
 * the window says `failure` and shows where to set one up.
 */
function agentFor(picked: string | null, failure: string): Agent | null {
  const { tools, providers, launchSettings } = useAppStore.getState()
  if (agentsChecking(tools, providers)) return null
  const agent = chatAgent(tools, providers, launchSettings, picked)
  if (agent === null) setUpAgent(failure)
  return agent
}

/** The draft on the page of the project `pageId`, also while it is being handed on. */
export const draftOn = (
  { leaving, drafts }: Pick<NewTaskState, 'leaving' | 'drafts'>,
  pageId: number,
): TaskDraft => leaving[pageId]?.draft ?? drafts[pageId] ?? NO_DRAFT

export const useNewTask = create<NewTaskState>()((set, get) => {
  /** Records the agent at work on a page, or that none is any more. */
  function setNaming(pageId: number, run: NamingRun | null): void {
    const naming: Record<number, NamingRun> = { ...get().naming }
    if (run === null) delete naming[pageId]
    else naming[pageId] = run
    set({ naming })
  }

  /** Records the task being handed on from a page, or that none is any more. */
  function setLeaving(pageId: number, task: Leaving | null): void {
    const leaving: Record<number, Leaving> = { ...get().leaving }
    if (task === null) delete leaving[pageId]
    else leaving[pageId] = task
    set({ leaving })
  }

  const setDraft = (pageId: number, draft: TaskDraft): void =>
    set({ drafts: withDraft(get().drafts, pageId, draft) })

  /**
   * Makes the draft on a page an issue of its project, to do, for the agent
   * picked, and starts the page over blank, once `setLeaving` says that the
   * task has gone. `null` where it was not made one, and the draft is still
   * on its page; `failure` is what the window says for want of an agent.
   */
  async function handOn(
    pageId: number,
    starting: boolean,
    failure: string,
  ): Promise<{ id: number; projectRoot: string; agent: QueuedAgent } | null> {
    const app = useAppStore.getState()
    const draft = draftOn(get(), pageId)
    const project = draftProject(pageId, draft, app.projects)
    // Once, however often it is asked for meanwhile.
    if (project === null || !canQueue(draft) || get().leaving[pageId] !== undefined) return null
    const assignee = agentFor(get().assignee, failure)
    const agent = assignee === null ? null : queuedAgent(assignee.id)
    if (agent === null) return null
    get().stopNaming(pageId)
    setLeaving(pageId, { draft, starting })
    const branch = typedIssueBranch(draft.branch)
    const issue = await app.addIssue({
      projectId: project.id,
      title: draft.title.trim(),
      description: draft.body,
      status: 'todo',
      priority: draft.priority,
      branch: branch === '' ? null : branch,
    })
    if (issue === null) {
      setLeaving(pageId, null)
      return null
    }
    setDraft(pageId, NO_DRAFT)
    return { id: issue.id, projectRoot: project.root, agent }
  }

  return {
    ...readKept(),
    naming: {},
    leaving: {},

    setNamer(id) {
      set({ namer: id })
    },

    setAssignee(id) {
      set({ assignee: id })
    },

    edit(pageId, changes) {
      if (get().leaving[pageId] !== undefined) return
      setDraft(pageId, { ...draftOn(get(), pageId), ...changes })
    },

    async name(pageId) {
      const asked = draftOn(get(), pageId)
      if (get().naming[pageId] !== undefined || !canName(asked)) return
      const agent = agentFor(get().namer, messages().tasks.couldNotGenerate)
      if (agent === null) return
      const { projects } = useAppStore.getState()
      const open = openNames(asked)
      const run: NamingRun = { id: crypto.randomUUID(), ...open }
      setNaming(pageId, run)
      const answer = await api
        .nameIssue({
          run: run.id,
          agentId: agent.id,
          projectId: draftProject(pageId, asked, projects)?.id ?? null,
          title: open.title ? '' : asked.title.trim(),
          description: asked.body,
        })
        .catch((error: unknown) => ({ ok: false as const, message: String(error) }))
      // Stopped meanwhile, or the draft was queued.
      if (get().naming[pageId]?.id !== run.id) return
      setNaming(pageId, null)
      if (!answer.ok) {
        toast.error(messages().tasks.couldNotGenerate, { description: answer.message })
        return
      }
      if (answer.value === null) return
      const now = draftOn(get(), pageId)
      const filled = filledIn(asked, now, answer.value)
      setDraft(pageId, { ...now, ...filled, named: { ...now.named, ...filled } })
    },

    stopNaming(pageId) {
      const run = get().naming[pageId]
      if (run === undefined) return
      api.stopNamingIssue(run.id)
      setNaming(pageId, null)
    },

    async queue(pageId, land) {
      const issue = await handOn(pageId, false, messages().tasks.couldNotQueue)
      if (issue === null) return false
      land(issue, () => {
        useWorkQueue.getState().enqueue(issue.id, issue.agent)
        setLeaving(pageId, null)
      })
      return true
    },

    async start(pageId) {
      const { projects, sendIssueToAgent, selectTab, closeTab } = useAppStore.getState()
      const root = projects.find((project) => project.id === pageId)?.root
      if (root === undefined) return false
      const issue = await handOn(pageId, true, messages().common.couldNotStartSession)
      if (issue === null) return false
      // It waits there until the agent has it, and where the agent does not start.
      useWorkQueue.getState().enqueue(issue.id, issue.agent)
      const shown = (): boolean =>
        samePage(useAppStore.getState().currentPage, projectPage(root, 'new-task'))
      const started = await sendIssueToAgent(issue.id, issue.agent.id, { show: shown })
      if (!started && shown()) selectTab(issue.projectRoot, projectPageTab('tasks'), false)
      closeTab(root, projectPageTab('new-task'))
      setLeaving(pageId, null)
      return started
    },
  }
})

/** The keeping to come, of what changed meanwhile, as typing changes it many times a second. */
let keeping: ReturnType<typeof setTimeout> | undefined
const KEEP_DELAY_MS = 300

/** Whether the window is going, with no time left to keep anything later. */
let going = false

function keepNow(): void {
  clearTimeout(keeping)
  keeping = undefined
  keep(useNewTask.getState())
}

// What was written is kept a moment after it changed, and at once as the
// window goes, when the editor may only then hand on what was typed last.
useNewTask.subscribe((state, previous) => {
  if (
    state.namer === previous.namer &&
    state.assignee === previous.assignee &&
    state.drafts === previous.drafts
  ) {
    return
  }
  clearTimeout(keeping)
  if (going) keepNow()
  else keeping = setTimeout(keepNow, KEEP_DELAY_MS)
})
window.addEventListener('pagehide', () => {
  going = true
  if (keeping !== undefined) keepNow()
})

// The pictures and videos no issue's description needs go, but not those of
// the drafts, which only the window keeps.
api.tidyIssueMedia(
  Object.values(useNewTask.getState().drafts).flatMap((draft) => issueMediaNames(draft.body)),
)
