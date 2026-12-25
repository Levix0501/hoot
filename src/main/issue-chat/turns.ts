import fs from 'node:fs/promises'
import path from 'node:path'
import { messages } from '../../shared/i18n/messages'
import type { Project } from '../../shared/ipc'
import type { ChatMediaKind, ChatOutcome, ChatTurn } from '../../shared/issue-chat'
import { issueMediaPaths, issueMediaType } from '../../shared/issue-media'
import type { IssueNaming } from '../../shared/issue-naming'
import { composeNaming, parseNames } from './issue-namer-protocol'
import {
  composeTurn,
  issueProject,
  parseReply,
  projectNames,
  type ShownAttachment,
} from './issue-writer-protocol'

/**
 * What an agent is asked for in the background: to write an issue from what
 * the user says in the chat, or to name one the user wrote, its draft, with
 * a title, a priority and a branch. What it is told goes by it (see
 * `WriterInstructions`), and so does how a turn is put to it and how its
 * reply is read back.
 */
export type WriterJob = 'write' | 'name'

/** What an agent is told for a job, in place of its harness's own instructions, as each run starts. */
export type WriterInstructions = (job: WriterJob) => string

/** A turn as the agents take it: with its job, and this computer's projects, which the issue is about one of. */
export type JobTurn = Omit<ChatTurn, 'agentId'> & { job: WriterJob; projects: Project[] }

/** The types of the pictures any model that takes pictures takes. */
const SHOWN_PICTURES: ReadonlySet<string> = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
])

/** What a picture or a video a description shows is attached as: a file where no model takes it. */
function shownKind(file: string): ChatMediaKind {
  const type = issueMediaType(file)
  if (type.startsWith('video/')) return 'video'
  return SHOWN_PICTURES.has(type) ? 'image' : 'file'
}

/** Whether there is a file at `file`. */
const isThere = (file: string): Promise<boolean> =>
  fs.stat(file).then(
    (stats) => stats.isFile(),
    () => false,
  )

/**
 * The turn that asks an agent to name an issue the user wrote, which starts
 * a conversation of its own: with the pictures and videos its description
 * shows attached, by their paths (see `givenIssueMedia`), but for those that
 * are gone.
 */
export async function namingTurn(
  { run, projectId, title, description }: Omit<IssueNaming, 'agentId'>,
  projects: Project[],
): Promise<JobTurn> {
  const shown = issueMediaPaths(description)
  const there = await Promise.all(shown.map(isThere))
  return {
    job: 'name',
    conversation: run,
    picked: null,
    text: '',
    draft: { title, projectId, priority: 0, branch: null, description },
    attachments: shown
      .filter((_file, index) => there[index])
      .map((file) => ({
        name: path.basename(file),
        kind: shownKind(file),
        path: file,
        fresh: true,
      })),
    projects,
  }
}

/** What a turn is about, as the agent is told of it and its reply is read back. */
export type TurnContext = Pick<JobTurn, 'job' | 'text' | 'picked' | 'draft' | 'projects'>

/**
 * A turn as the agent reads it (see `composeTurn` and `composeNaming`), with
 * the projects by the names it knows them by (see `projectNames`).
 */
export function turnText(turn: TurnContext, attachments: readonly ShownAttachment[]): string {
  const names = projectNames(turn.projects)
  const nameOf = (projectId: number | null): string | null =>
    projectId === null ? null : (names.get(projectId) ?? null)
  const { draft } = turn
  if (turn.job === 'name') {
    return composeNaming({
      project: nameOf(draft?.projectId ?? null),
      title: draft?.title ?? '',
      description: draft?.description ?? '',
      attachments,
    })
  }
  return composeTurn({
    text: turn.text,
    projects: [...names.values()],
    picked: nameOf(turn.picked),
    draft:
      draft === null
        ? null
        : {
            title: draft.title,
            project: nameOf(draft.projectId),
            priority: draft.priority,
            branch: draft.branch,
            description: draft.description,
          },
    attachments,
  })
}

/**
 * What the agent's reply to a turn comes to: the issue it wrote, about the
 * project it named (see `issueProject`), or the names it gave one, as an
 * issue without a description; or what it says instead. Throws for a reply
 * of nothing.
 */
export function turnOutcome(said: string, turn: TurnContext): ChatOutcome {
  const reply = turn.job === 'name' ? parseNames(said) : parseReply(said)
  if (reply.kind === 'empty') throw new Error(messages().tasks.writer.answeredNothing)
  if (reply.kind === 'reply') return { kind: 'reply', text: reply.text }
  const { project, ...issue } = reply.issue
  return { kind: 'issue', issue: { ...issue, projectId: issueProject(project, turn) } }
}
