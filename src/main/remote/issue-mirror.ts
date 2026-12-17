import type { BirpcReturn } from 'birpc'
import { z } from 'zod'
import type { Issue, IssueChanges, IssueResult, NewIssue } from '../../shared/issues'
import { parseRemoteId, remoteId } from '../../shared/remote'
import {
  hostDeleteResult,
  hostIssue,
  hostIssueList,
  hostIssueResult,
  hostListingPart,
  hostRowId,
  MAX_ISSUE_ITEMS,
  MAX_LISTED,
  type ClientFunctions,
  type DeleteIssueResult,
  type HostFunctions,
} from './remote-protocol'

type HostRpc = BirpcReturn<HostFunctions, ClientFunctions>

/** Asks the computer something and checks its answer as `schema` says, or says why it could not. */
export type Ask = <T, F>(
  schema: z.ZodType<T>,
  call: (rpc: HostRpc) => Promise<unknown>,
  failure: (message: string) => F,
) => Promise<T | F>

/** What the window hears of another computer's issues, by their ids in the window. */
export interface IssueMirrorEvents {
  /** Issues created or changed there, or that the window did not show before. */
  issuesChanged(issues: Issue[]): void
  /** Issues deleted there, or that the window no longer shows. */
  issuesDeleted(ids: number[]): void
}

/** The functions the computer calls on this one about its issues. */
export type IssueFunctions = Pick<
  ClientFunctions,
  'issuesListing' | 'issuesListed' | 'issuesChanged' | 'issuesDeleted'
>

/** Why a request about something of another computer's failed: it is not that computer's. */
export const NOT_ITS_OWN = 'Invalid request.'

/** A call's failure, saying why. */
export function failedWith(message: string): { ok: false; message: string } {
  return { ok: false, message }
}

/**
 * The items of a list the host sent that are what they should be: one that
 * is not is left out alone.
 */
export function readable<T>(schema: z.ZodType<T>, items: readonly unknown[]): T[] {
  return items.flatMap((item) => {
    const parsed = schema.safeParse(item)
    return parsed.success ? [parsed.data] : []
  })
}

/** Whether two lists hold the same, as JSON tells. */
export function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

const ids = z.array(hostRowId).max(MAX_LISTED)

/**
 * What this computer's window shows of another computer's issues: those its
 * own window shows, as it lists them. The window knows each by an id that
 * tells it from this computer's and from every other computer's (see
 * `remoteId`); the computer, by its own. They stay while the connection is
 * down, and what the computer lists once it is back replaces them. What the
 * window does with them goes there.
 */
export class IssueMirror {
  /** By the computer's own ids. */
  private issues = new Map<number, Issue>()
  /** What the computer is listing, until it is done (see `issuesListing`). */
  private listing: Issue[] | null = null

  constructor(
    private readonly options: {
      /** The computer's slot (see `RemoteComputer.slot`). */
      slot: number
      events: IssueMirrorEvents
      ask: Ask
    },
  ) {}

  readonly functions: IssueFunctions = {
    issuesListing: (issues) => this.takeListing(issues),
    issuesListed: () => this.takeListed(),
    issuesChanged: (issues) => this.takeChanged(issues),
    issuesDeleted: (deleted) => this.takeDeleted(deleted),
  }

  /** The connection is up: what the computer lists next replaces what the window kept. */
  connected(): void {
    this.listing = null
  }

  /** Takes everything out of the window: the computer was removed. */
  forget(): void {
    this.listing = null
    if (this.issues.size === 0) return
    const gone = [...this.issues.keys()].map((id) => this.windowId(id))
    this.issues.clear()
    this.options.events.issuesDeleted(gone)
  }

  /** The computer's own id of an id the window gives, if it is one of the computer's. */
  ownId(id: number): number | null {
    const parsed = parseRemoteId(id)
    return parsed?.slot === this.options.slot ? parsed.id : null
  }

  list(): Issue[] {
    return [...this.issues.values()].map((issue) => this.windowIssue(issue))
  }

  /** Creates an issue in a project there. */
  createIssue(issue: NewIssue): Promise<IssueResult> {
    const projectId = this.ownProject(issue.projectId)
    if (projectId === undefined) return Promise.resolve(failedWith(NOT_ITS_OWN))
    return this.issueResult((rpc) => rpc.createIssue({ ...issue, projectId }))
  }

  updateIssue(id: number, changes: IssueChanges): Promise<IssueResult> {
    const own = this.ownId(id)
    const projectId =
      changes.projectId === undefined ? undefined : this.ownProject(changes.projectId)
    if (own === null || (changes.projectId !== undefined && projectId === undefined)) {
      return Promise.resolve(failedWith(NOT_ITS_OWN))
    }
    return this.issueResult((rpc) =>
      rpc.updateIssue(own, projectId === undefined ? changes : { ...changes, projectId }),
    )
  }

  async deleteIssue(id: number): Promise<DeleteIssueResult> {
    const own = this.ownId(id)
    if (own === null) return failedWith(NOT_ITS_OWN)
    return this.options.ask(hostDeleteResult, (rpc) => rpc.deleteIssue(own), failedWith)
  }

  /** An issue's project, or none, by the computer's id; `undefined` for one of another computer. */
  private ownProject(projectId: number | null): number | null | undefined {
    if (projectId === null) return null
    return this.ownId(projectId) ?? undefined
  }

  private async issueResult(call: (rpc: HostRpc) => Promise<unknown>): Promise<IssueResult> {
    const answer = await this.options.ask(hostIssueResult, call, failedWith)
    return answer.ok ? { ok: true, issue: this.windowIssue(answer.issue) } : answer
  }

  /** An id of the computer's as the window knows it. */
  private windowId(id: number): number {
    return remoteId(this.options.slot, id)
  }

  private windowIssue(issue: Issue): Issue {
    return {
      ...issue,
      id: this.windowId(issue.id),
      projectId: issue.projectId === null ? null : this.windowId(issue.projectId),
    }
  }

  private takeListing(issues: unknown): void {
    const parsed = hostListingPart.safeParse(issues)
    if (!parsed.success) return
    const listing = (this.listing ??= [])
    // Beyond so many, the computer is taken for broken, and the rest left out.
    if (listing.length < MAX_ISSUE_ITEMS) listing.push(...readable(hostIssue, parsed.data))
  }

  private takeListed(): void {
    const listing = this.listing ?? []
    this.listing = null
    const { events } = this.options
    const listed = new Map(listing.map((issue) => [issue.id, issue]))
    const gone = [...this.issues.keys()].filter((id) => !listed.has(id))
    const changed = [...listed.values()].filter((issue) => !same(this.issues.get(issue.id), issue))
    this.issues = listed
    if (gone.length > 0) events.issuesDeleted(gone.map((id) => this.windowId(id)))
    if (changed.length > 0) events.issuesChanged(changed.map((issue) => this.windowIssue(issue)))
  }

  private takeChanged(value: unknown): void {
    const parsed = hostIssueList.safeParse(value)
    if (!parsed.success) return
    const changed = readable(hostIssue, parsed.data)
    if (changed.length === 0) return
    for (const issue of changed) this.issues.set(issue.id, issue)
    this.options.events.issuesChanged(changed.map((issue) => this.windowIssue(issue)))
  }

  private takeDeleted(value: unknown): void {
    const parsed = ids.safeParse(value)
    if (!parsed.success) return
    const gone = parsed.data.filter((id) => this.issues.delete(id))
    if (gone.length > 0) this.options.events.issuesDeleted(gone.map((id) => this.windowId(id)))
  }
}
