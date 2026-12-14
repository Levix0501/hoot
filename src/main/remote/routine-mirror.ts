import type { BirpcReturn } from 'birpc'
import type { ChatInfo, SavedSessionInfo } from '../../shared/chats'
import { parseRemoteId, remoteId } from '../../shared/remote'
import type {
  DeleteRoutineResult,
  Routine,
  RoutineChanges,
  RoutineDraft,
  RoutineResult,
  RunRoutineRequest,
  RunRoutineResult,
} from '../../shared/routines'
import { failedWith, NOT_ITS_OWN, readable, same, type Ask } from './issue-mirror'
import {
  hostDeleteResult,
  hostListingPart,
  hostRoutine,
  hostRoutineResult,
  hostRunRoutineResult,
  MAX_LISTED,
  type ClientFunctions,
  type HostFunctions,
} from './remote-protocol'

type HostRpc = BirpcReturn<HostFunctions, ClientFunctions>

/** What the window hears of another computer's routines. */
export interface RoutineMirrorEvents {
  /** The routines changed there, or show there or no longer do. */
  routinesChanged(): void
}

/** The functions the computer calls on this one about its routines. */
export type RoutineFunctions = Pick<ClientFunctions, 'routinesListing' | 'routinesListed'>

/**
 * What this computer's window shows of another computer's routines, as it
 * lists them: those its own Routines page shows. The window knows each, and
 * its project, by an id that tells it from this computer's and from every
 * other computer's (see `remoteId`); the computer, by its own. They stay
 * while the connection is down, and what the computer lists once it is back
 * replaces them. What the window does with them goes there, and runs there.
 */
export class RoutineMirror {
  /** By the computer's own ids. */
  private routines: Routine[] = []
  /** What the computer is listing, until it is done (see `routinesListing`). */
  private listing: Routine[] | null = null

  constructor(
    private readonly options: {
      /** The computer's slot (see `RemoteComputer.slot`). */
      slot: number
      events: RoutineMirrorEvents
      ask: Ask
      /** A chat of the computer's, as the window knows it. */
      chat(id: string): ChatInfo | undefined
      /** A saved session of the computer's, as the window knows it. */
      savedSession(id: string): SavedSessionInfo | undefined
      /** A path of the computer's as the window knows it. */
      windowPath(path: string): string
      /** What a call says when the computer answered what this Hoot cannot read. */
      unreadable(): string
    },
  ) {}

  readonly functions: RoutineFunctions = {
    routinesListing: (routines) => this.takeListing(routines),
    routinesListed: () => this.takeListed(),
  }

  /** The connection is up: what the computer lists next replaces what the window kept. */
  connected(): void {
    this.listing = null
  }

  /** Takes the routines out of the window: the computer was removed. */
  forget(): void {
    this.listing = null
    if (this.routines.length === 0) return
    this.routines = []
    this.options.events.routinesChanged()
  }

  list(): Routine[] {
    return this.routines.map((routine) => this.windowRoutine(routine))
  }

  /**
   * Creates a routine of a project there. One of no project is this
   * computer's: the window makes it here.
   */
  createRoutine(draft: RoutineDraft): Promise<RoutineResult> {
    const projectId = draft.projectId === null ? null : this.ownId(draft.projectId)
    if (projectId === null) return Promise.resolve(failedWith(NOT_ITS_OWN))
    return this.routineResult((rpc) => rpc.createRoutine({ ...draft, projectId }))
  }

  /** Changes a routine there, which stays there: of one of its projects, or of none. */
  updateRoutine(id: number, changes: RoutineChanges): Promise<RoutineResult> {
    const own = this.ownId(id)
    if (own === null) return Promise.resolve(failedWith(NOT_ITS_OWN))
    const { projectId } = changes
    if (projectId === undefined || projectId === null) {
      return this.routineResult((rpc) => rpc.updateRoutine(own, changes))
    }
    const ownProject = this.ownId(projectId)
    if (ownProject === null) return Promise.resolve(failedWith(NOT_ITS_OWN))
    return this.routineResult((rpc) =>
      rpc.updateRoutine(own, { ...changes, projectId: ownProject }),
    )
  }

  duplicateRoutine(id: number): Promise<RoutineResult> {
    const own = this.ownId(id)
    if (own === null) return Promise.resolve(failedWith(NOT_ITS_OWN))
    return this.routineResult((rpc) => rpc.duplicateRoutine(own))
  }

  async deleteRoutine(id: number): Promise<DeleteRoutineResult> {
    const own = this.ownId(id)
    if (own === null) return failedWith(NOT_ITS_OWN)
    return this.options.ask(hostDeleteResult, (rpc) => rpc.deleteRoutine(own), failedWith)
  }

  /**
   * Runs a routine there with one of the computer's agents: in a chat there,
   * or in a saved session of its project there, maybe in a new worktree.
   */
  async runRoutine(request: RunRoutineRequest): Promise<RunRoutineResult> {
    const own = this.ownId(request.routineId)
    if (own === null) return failedWith(NOT_ITS_OWN)
    const answer = await this.options.ask(
      hostRunRoutineResult,
      (rpc) => rpc.runRoutine({ routineId: own, agentId: request.agentId }),
      failedWith,
    )
    if (!answer.ok) return answer
    const routine = this.windowRoutine(answer.routine)
    // The computer listed what it made before it answered, unless it was taken for another's.
    if (answer.kind === 'chat') {
      const chat = this.options.chat(answer.chat.id)
      return chat
        ? { ok: true, kind: 'chat', chat, routine }
        : failedWith(this.options.unreadable())
    }
    const session = this.options.savedSession(answer.session.id)
    if (!session) return failedWith(this.options.unreadable())
    return {
      ...answer,
      session,
      worktreePath:
        answer.worktreePath === null ? null : this.options.windowPath(answer.worktreePath),
      routine,
    }
  }

  /** The computer's own id of an id the window gives, if it is one of the computer's. */
  private ownId(id: number): number | null {
    const parsed = parseRemoteId(id)
    return parsed?.slot === this.options.slot ? parsed.id : null
  }

  private async routineResult(call: (rpc: HostRpc) => Promise<unknown>): Promise<RoutineResult> {
    const answer = await this.options.ask(hostRoutineResult, call, failedWith)
    return answer.ok ? { ok: true, routine: this.windowRoutine(answer.routine) } : answer
  }

  /** A routine of the computer's as the window knows it. */
  private windowRoutine(routine: Routine): Routine {
    const { slot } = this.options
    return {
      ...routine,
      id: remoteId(slot, routine.id),
      projectId: routine.projectId === null ? null : remoteId(slot, routine.projectId),
    }
  }

  private takeListing(value: unknown): void {
    const parsed = hostListingPart.safeParse(value)
    if (!parsed.success) return
    const listing = (this.listing ??= [])
    // Beyond so many, the computer is taken for broken, and the rest left out.
    if (listing.length < MAX_LISTED) listing.push(...readable(hostRoutine, parsed.data))
  }

  private takeListed(): void {
    const listing = this.listing ?? []
    this.listing = null
    if (same(listing, this.routines)) return
    this.routines = listing
    this.options.events.routinesChanged()
  }
}
