import type { BirpcReturn } from 'birpc'
import { z } from 'zod'
import type { Dependency } from '../../shared/dependencies'
import type {
  CreateLabelResult,
  DependencyChangeResult,
  IssueLabelsRequest,
  LabelChangeResult,
  NewIssueDependency,
  NewLabelRequest,
  SubIssueChangeResult,
} from '../../shared/ipc'
import type { Issue, IssueChanges, IssueResult, NewIssue } from '../../shared/issues'
import type { Label, LabelEvent } from '../../shared/labels'
import { parseRemoteId, remoteId } from '../../shared/remote'
import type { ParentChange, SubIssueLink } from '../../shared/sub-issues'
import {
  hostCreateLabelResult,
  hostDeleteResult,
  hostDependency,
  hostIssue,
  hostIssueLabel,
  hostIssueList,
  hostIssueRest,
  hostIssueResult,
  hostLabel,
  hostLabelEvent,
  hostLabelGroup,
  hostLabels,
  hostListingPart,
  hostRowId,
  hostSubIssueLink,
  MAX_ISSUE_ITEMS,
  MAX_LISTED,
  type ClientFunctions,
  type DeleteIssueResult,
  type HostFunctions,
  type HostLabels,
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
  labelsChanged(): void
  labelEventsAdded(events: LabelEvent[]): void
  subIssuesChanged(): void
  dependenciesChanged(): void
}

/** The functions the computer calls on this one about its issues. */
export type IssueFunctions = Pick<
  ClientFunctions,
  | 'issuesListing'
  | 'issuesListed'
  | 'issuesChanged'
  | 'issuesDeleted'
  | 'labelsChanged'
  | 'labelEventsAdded'
  | 'subIssuesChanged'
  | 'dependenciesChanged'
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
 * own window shows, with the activity of their labels, its labels, and the
 * issues' parents and dependencies, as it lists them. The window knows each
 * by an id that tells it from this computer's and from every other
 * computer's (see `remoteId`); the computer, by its own. It stays while the
 * connection is down, and what the computer lists once it is back replaces
 * it. What the window does with them goes there.
 */
export class IssueMirror {
  /** By the computer's own ids, as are the rest. */
  private issues = new Map<number, Issue>()
  private labels: HostLabels = { groups: [], labels: [], issueLabels: [] }
  private labelEvents: LabelEvent[] = []
  private subIssues: SubIssueLink[] = []
  private dependencies: Dependency[] = []
  /** What the computer is listing, until it is done (see `issuesListing`). */
  private listing: { issues: Issue[]; labelEvents: LabelEvent[] } | null = null

  constructor(
    private readonly options: {
      /** The computer's slot (see `RemoteComputer.slot`). */
      slot: number
      events: IssueMirrorEvents
      ask: Ask
    },
  ) {}

  readonly functions: IssueFunctions = {
    issuesListing: (issues, labelEvents) => this.takeListing(issues, labelEvents),
    issuesListed: (rest) => this.takeListed(rest),
    issuesChanged: (issues) => this.takeChanged(issues),
    issuesDeleted: (deleted) => this.takeDeleted(deleted),
    labelsChanged: (labels) => this.takeLabels(labels),
    labelEventsAdded: (events) => this.takeLabelEvents(events),
    subIssuesChanged: (links) => this.takeSubIssues(links),
    dependenciesChanged: (links) => this.takeDependencies(links),
  }

  /** The connection is up: what the computer lists next replaces what the window kept. */
  connected(): void {
    this.listing = null
  }

  /** Takes everything out of the window: the computer was removed. */
  forget(): void {
    this.listing = null
    const { events } = this.options
    if (this.issues.size > 0) {
      const gone = [...this.issues.keys()].map((id) => this.windowId(id))
      this.issues.clear()
      events.issuesDeleted(gone)
    }
    this.labelEvents = []
    this.takeLabels({ groups: [], labels: [], issueLabels: [] })
    this.takeSubIssues([])
    this.takeDependencies([])
  }

  /** The computer's own id of an id the window gives, if it is one of the computer's. */
  ownId(id: number): number | null {
    const parsed = parseRemoteId(id)
    return parsed?.slot === this.options.slot ? parsed.id : null
  }

  list(): Issue[] {
    return [...this.issues.values()].map((issue) => this.windowIssue(issue))
  }

  listLabels(): HostLabels {
    return {
      groups: this.labels.groups.map((group) => ({ ...group, id: this.windowId(group.id) })),
      labels: this.labels.labels.map((label) => this.windowLabel(label)),
      issueLabels: this.labels.issueLabels.map(({ issueId, labelId }) => ({
        issueId: this.windowId(issueId),
        labelId: this.windowId(labelId),
      })),
    }
  }

  listLabelEvents(): LabelEvent[] {
    return this.labelEvents.map((event) => this.windowEvent(event))
  }

  listSubIssues(): SubIssueLink[] {
    return this.subIssues.map(({ issueId, parentId }) => ({
      issueId: this.windowId(issueId),
      parentId: this.windowId(parentId),
    }))
  }

  listDependencies(): Dependency[] {
    return this.dependencies.map((dependency) => this.windowDependency(dependency))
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

  createSubIssue(parentId: number, issue: NewIssue): Promise<IssueResult> {
    const parent = this.ownId(parentId)
    const projectId = this.ownProject(issue.projectId)
    if (parent === null || projectId === undefined) {
      return Promise.resolve(failedWith(NOT_ITS_OWN))
    }
    return this.issueResult((rpc) => rpc.createSubIssue(parent, { ...issue, projectId }))
  }

  async setIssueParents(changes: readonly ParentChange[]): Promise<SubIssueChangeResult> {
    const own = changes.map(({ issueId, parentId }) => ({
      issueId: this.ownId(issueId),
      parentId: parentId === null ? null : this.ownId(parentId),
    }))
    if (
      own.some(
        (change, index) =>
          change.issueId === null ||
          (changes[index]!.parentId !== null && change.parentId === null),
      )
    ) {
      return failedWith(NOT_ITS_OWN)
    }
    return this.options.ask(
      hostDeleteResult,
      (rpc) => rpc.setIssueParents(own as ParentChange[]),
      failedWith,
    )
  }

  async changeDependencies(change: {
    add: readonly Dependency[]
    remove: readonly Dependency[]
  }): Promise<DependencyChangeResult> {
    const add = this.ownDependencies(change.add)
    const remove = this.ownDependencies(change.remove)
    if (add === null || remove === null) return failedWith(NOT_ITS_OWN)
    return this.options.ask(
      hostDeleteResult,
      (rpc) => rpc.changeDependencies({ add, remove }),
      failedWith,
    )
  }

  createDependentIssue(issue: NewIssue, dependency: NewIssueDependency): Promise<IssueResult> {
    const projectId = this.ownProject(issue.projectId)
    const other = this.ownId('blocking' in dependency ? dependency.blocking : dependency.blockedBy)
    if (projectId === undefined || other === null) return Promise.resolve(failedWith(NOT_ITS_OWN))
    const made = 'blocking' in dependency ? { blocking: other } : { blockedBy: other }
    return this.issueResult((rpc) => rpc.createDependentIssue({ ...issue, projectId }, made))
  }

  async changeIssueLabels(issueId: number, change: IssueLabelsRequest): Promise<LabelChangeResult> {
    const own = this.ownId(issueId)
    const add = change.add.map((id) => this.ownId(id))
    const remove = change.remove.map((id) => this.ownId(id))
    if (own === null || add.includes(null) || remove.includes(null)) {
      return failedWith(NOT_ITS_OWN)
    }
    return this.options.ask(
      hostDeleteResult,
      (rpc) => rpc.changeIssueLabels(own, { add: add as number[], remove: remove as number[] }),
      failedWith,
    )
  }

  /** Creates a label there, as an issue's label picker does, and gives it to the issue. */
  async createLabel(label: NewLabelRequest): Promise<CreateLabelResult> {
    const issueId = label.issueId === undefined ? undefined : this.ownId(label.issueId)
    const groupId = label.groupId === null ? null : this.ownId(label.groupId)
    if (issueId === null || (label.groupId !== null && groupId === null)) {
      return failedWith(NOT_ITS_OWN)
    }
    const answer = await this.options.ask(
      hostCreateLabelResult,
      (rpc) =>
        rpc.createLabel({ ...label, groupId, ...(issueId === undefined ? {} : { issueId }) }),
      failedWith,
    )
    return answer.ok ? { ok: true, label: this.windowLabel(answer.label) } : answer
  }

  /** An issue's project, or none, by the computer's id; `undefined` for one of another computer. */
  private ownProject(projectId: number | null): number | null | undefined {
    if (projectId === null) return null
    return this.ownId(projectId) ?? undefined
  }

  private ownDependencies(dependencies: readonly Dependency[]): Dependency[] | null {
    const own: Dependency[] = []
    for (const { issueId, blockedById } of dependencies) {
      const issue = this.ownId(issueId)
      const blockedBy = this.ownId(blockedById)
      if (issue === null || blockedBy === null) return null
      own.push({ issueId: issue, blockedById: blockedBy })
    }
    return own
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

  private windowLabel(label: Label): Label {
    return {
      ...label,
      id: this.windowId(label.id),
      groupId: label.groupId === null ? null : this.windowId(label.groupId),
    }
  }

  private windowEvent(event: LabelEvent): LabelEvent {
    return { ...event, id: this.windowId(event.id), issueId: this.windowId(event.issueId) }
  }

  private windowDependency({ issueId, blockedById }: Dependency): Dependency {
    return { issueId: this.windowId(issueId), blockedById: this.windowId(blockedById) }
  }

  private takeListing(issues: unknown, labelEvents: unknown): void {
    const parsedIssues = hostListingPart.safeParse(issues)
    const parsedEvents = hostListingPart.safeParse(labelEvents)
    if (!parsedIssues.success || !parsedEvents.success) return
    const listing = (this.listing ??= { issues: [], labelEvents: [] })
    // Beyond so many, the computer is taken for broken, and the rest left out.
    if (listing.issues.length < MAX_ISSUE_ITEMS) {
      listing.issues.push(...readable(hostIssue, parsedIssues.data))
    }
    if (listing.labelEvents.length < MAX_ISSUE_ITEMS) {
      listing.labelEvents.push(...readable(hostLabelEvent, parsedEvents.data))
    }
  }

  private takeListed(value: unknown): void {
    const listing = this.listing ?? { issues: [], labelEvents: [] }
    this.listing = null
    const parsed = hostIssueRest.safeParse(value)
    if (!parsed.success) {
      console.error('Another computer listed issues Hoot cannot read:', parsed.error)
      return
    }
    const { events } = this.options
    const listed = new Map(listing.issues.map((issue) => [issue.id, issue]))
    const gone = [...this.issues.keys()].filter((id) => !listed.has(id))
    const changed = [...listed.values()].filter((issue) => !same(this.issues.get(issue.id), issue))
    this.issues = listed
    if (gone.length > 0) events.issuesDeleted(gone.map((id) => this.windowId(id)))
    if (changed.length > 0) events.issuesChanged(changed.map((issue) => this.windowIssue(issue)))
    this.takeLabels(parsed.data.labels)
    const known = new Set(this.labelEvents.map((event) => event.id))
    this.labelEvents = listing.labelEvents
    const added = listing.labelEvents.filter((event) => !known.has(event.id))
    if (added.length > 0) events.labelEventsAdded(added.map((event) => this.windowEvent(event)))
    this.takeSubIssues(parsed.data.subIssues)
    this.takeDependencies(parsed.data.dependencies)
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

  private takeLabels(value: unknown): void {
    const parsed = hostLabels.safeParse(value)
    if (!parsed.success) return
    const labels: HostLabels = {
      groups: readable(hostLabelGroup, parsed.data.groups),
      labels: readable(hostLabel, parsed.data.labels),
      issueLabels: readable(hostIssueLabel, parsed.data.issueLabels),
    }
    if (same(labels, this.labels)) return
    this.labels = labels
    this.options.events.labelsChanged()
  }

  private takeLabelEvents(value: unknown): void {
    const parsed = hostListingPart.safeParse(value)
    if (!parsed.success) return
    const known = new Set(this.labelEvents.map((event) => event.id))
    const added = readable(hostLabelEvent, parsed.data).filter((event) => !known.has(event.id))
    if (added.length === 0 || this.labelEvents.length >= MAX_ISSUE_ITEMS) return
    this.labelEvents = [...this.labelEvents, ...added]
    this.options.events.labelEventsAdded(added.map((event) => this.windowEvent(event)))
  }

  private takeSubIssues(value: unknown): void {
    const parsed = z.array(z.unknown()).max(MAX_ISSUE_ITEMS).safeParse(value)
    if (!parsed.success) return
    const links = readable(hostSubIssueLink, parsed.data)
    if (same(links, this.subIssues)) return
    this.subIssues = links
    this.options.events.subIssuesChanged()
  }

  private takeDependencies(value: unknown): void {
    const parsed = z.array(z.unknown()).max(MAX_ISSUE_ITEMS).safeParse(value)
    if (!parsed.success) return
    const links = readable(hostDependency, parsed.data)
    if (same(links, this.dependencies)) return
    this.dependencies = links
    this.options.events.dependenciesChanged()
  }
}
