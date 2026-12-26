import type { BirpcReturn } from 'birpc'
import type { SavedSessionInfo } from '../../shared/chats'
import { messages } from '../../shared/i18n/messages'
import { parseRemoteId, remoteId } from '../../shared/remote'
import type {
  DeleteScheduledTaskResult,
  RunScheduledTaskRequest,
  RunScheduledTaskResult,
  ScheduledTask,
  ScheduledTaskChanges,
  ScheduledTaskDraft,
  ScheduledTaskResult,
} from '../../shared/scheduled-tasks'
import { failedWith, NOT_ITS_OWN, readable, same, type Ask } from './issue-mirror'
import {
  hostDeleteResult,
  hostListingPart,
  hostRunResult,
  hostScheduledTask,
  hostTaskResult,
  MAX_LISTED,
  type ClientFunctions,
  type HostFunctions,
} from './remote-protocol'

type HostRpc = BirpcReturn<HostFunctions, ClientFunctions>

/** What the window hears of another computer's scheduled tasks. */
export interface ScheduledTaskMirrorEvents {
  /** The scheduled tasks changed there, or show there or no longer do. */
  scheduledTasksChanged(): void
}

/** The functions the computer calls on this one about its scheduled tasks. */
export type ScheduledTaskFunctions = Pick<ClientFunctions, 'routinesListing' | 'routinesListed'>

/**
 * What a Hoot from before tasks had a schedule answers to what it cannot
 * take, as one is. A newer one says 'Invalid task.'.
 */
const REFUSED_BY_OLDER = 'Invalid routine.'

/**
 * What this computer's window shows of another computer's scheduled tasks, as
 * it lists them: those its own Scheduled page shows. The window knows each,
 * and its project, by an id that tells it from this computer's and from
 * every other computer's (see `remoteId`); the computer, by its own. They
 * stay while the connection is down, and what the computer lists once it is
 * back replaces them. What the window does with them goes there, and they run
 * there, on their schedules as the computer's own Hoot has them.
 */
export class ScheduledTaskMirror {
  /** By the computer's own ids. */
  private tasks: ScheduledTask[] = []
  /** What the computer is listing, until it is done (see `routinesListing`). */
  private listing: ScheduledTask[] | null = null

  constructor(
    private readonly options: {
      /** The computer's slot (see `RemoteComputer.slot`). */
      slot: number
      events: ScheduledTaskMirrorEvents
      ask: Ask
      /** A saved session of the computer's, as the window knows it. */
      savedSession(id: string): SavedSessionInfo | undefined
      /** A path of the computer's as the window knows it. */
      windowPath(path: string): string
      /** What a call says when the computer answered what this Hoot cannot read. */
      unreadable(): string
    },
  ) {}

  readonly functions: ScheduledTaskFunctions = {
    routinesListing: (tasks) => this.takeListing(tasks),
    routinesListed: () => this.takeListed(),
  }

  /** The connection is up: what the computer lists next replaces what the window kept. */
  connected(): void {
    this.listing = null
  }

  /** Takes the scheduled tasks out of the window: the computer was removed. */
  forget(): void {
    this.listing = null
    if (this.tasks.length === 0) return
    this.tasks = []
    this.options.events.scheduledTasksChanged()
  }

  list(): ScheduledTask[] {
    return this.tasks.map((task) => this.windowTask(task))
  }

  /**
   * Creates a scheduled task of a project there. One of no project is this
   * computer's: the window makes it here.
   */
  create(draft: ScheduledTaskDraft): Promise<ScheduledTaskResult> {
    const projectId = draft.projectId === null ? null : this.ownId(draft.projectId)
    if (projectId === null) return Promise.resolve(failedWith(NOT_ITS_OWN))
    const { schedule, ...rest } = draft
    // A Hoot from before asks whether it is pinned.
    const sent = { pinned: false, ...rest, projectId, ...(schedule === null ? {} : { schedule }) }
    return this.changed((rpc) => rpc.createRoutine(sent))
  }

  /**
   * Changes a scheduled task there, which stays there: of one of its
   * projects, or of none. Its schedule and whether it is paused are sent only
   * as they change, so that a Hoot from before there were any takes the rest.
   */
  update(id: number, changes: ScheduledTaskChanges): Promise<ScheduledTaskResult> {
    const own = this.ownId(id)
    if (own === null) return Promise.resolve(failedWith(NOT_ITS_OWN))
    const current = this.tasks.find((task) => task.id === own)
    const { schedule, paused, projectId, ...rest } = changes
    const sent: ScheduledTaskChanges = rest
    if (schedule !== undefined && schedule !== current?.schedule) sent.schedule = schedule
    if (paused !== undefined && paused !== current?.paused) sent.paused = paused
    if (projectId === null) sent.projectId = null
    else if (projectId !== undefined) {
      const ownProject = this.ownId(projectId)
      if (ownProject === null) return Promise.resolve(failedWith(NOT_ITS_OWN))
      sent.projectId = ownProject
    }
    return this.changed((rpc) => rpc.updateRoutine(own, sent))
  }

  async delete(id: number): Promise<DeleteScheduledTaskResult> {
    const own = this.ownId(id)
    if (own === null) return failedWith(NOT_ITS_OWN)
    return this.options.ask(hostDeleteResult, (rpc) => rpc.deleteRoutine(own), failedWith)
  }

  /**
   * Runs a scheduled task there now with one of the computer's agents, in a
   * saved session of its project there, maybe in a new worktree.
   */
  async run(request: RunScheduledTaskRequest): Promise<RunScheduledTaskResult> {
    const own = this.ownId(request.taskId)
    if (own === null) return failedWith(NOT_ITS_OWN)
    // A Hoot that still has chats would run one without a project in a chat, which nothing shows here.
    if (this.tasks.find((task) => task.id === own)?.projectId === null) {
      return failedWith(messages().scheduled.needsProject)
    }
    const answer = await this.options.ask(
      hostRunResult,
      (rpc) => rpc.runRoutine({ routineId: own, agentId: request.agentId }),
      failedWith,
    )
    if (!answer.ok) return answer
    // The computer listed what it made before it answered, unless it was taken for another's.
    const session = this.options.savedSession(answer.session.id)
    if (!session) return failedWith(this.options.unreadable())
    const { routine, worktreePath, branch, warning } = answer
    return {
      ok: true,
      session,
      worktreePath: worktreePath === null ? null : this.options.windowPath(worktreePath),
      branch,
      warning,
      task: this.windowTask(routine),
    }
  }

  /** The computer's own id of an id the window gives, if it is one of the computer's. */
  private ownId(id: number): number | null {
    const parsed = parseRemoteId(id)
    return parsed?.slot === this.options.slot ? parsed.id : null
  }

  private async changed(call: (rpc: HostRpc) => Promise<unknown>): Promise<ScheduledTaskResult> {
    const answer = await this.options.ask(hostTaskResult, call, failedWith)
    if (answer.ok) return { ok: true, task: this.windowTask(answer.routine) }
    return answer.message === REFUSED_BY_OLDER
      ? failedWith(messages().computers.problems.updateThere)
      : answer
  }

  /** A scheduled task of the computer's as the window knows it. */
  private windowTask(task: ScheduledTask): ScheduledTask {
    const { slot } = this.options
    return {
      ...task,
      id: remoteId(slot, task.id),
      projectId: task.projectId === null ? null : remoteId(slot, task.projectId),
    }
  }

  private takeListing(value: unknown): void {
    const parsed = hostListingPart.safeParse(value)
    if (!parsed.success) return
    const listing = (this.listing ??= [])
    // Beyond so many, the computer is taken for broken, and the rest left out.
    if (listing.length < MAX_LISTED) listing.push(...readable(hostScheduledTask, parsed.data))
  }

  private takeListed(): void {
    const listing = this.listing ?? []
    this.listing = null
    if (same(listing, this.tasks)) return
    this.tasks = listing
    this.options.events.scheduledTasksChanged()
  }
}
