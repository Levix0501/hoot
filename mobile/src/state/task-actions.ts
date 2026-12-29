import { router } from 'expo-router'
import { Alert } from 'react-native'
import type { WorkItem } from '../../../src/renderer/store/work-items'
import { messages } from '../../../src/shared/i18n/messages'
import type { ChatIssueText, ChatOutcome } from '../../../src/shared/issue-chat'
import type { IssuePriority } from '../../../src/shared/issues'
import { writesIssues } from '../../../src/shared/tools'
import type { Agent } from '../remote/host'
import { afterStart, openSaved, showSession, startingSize } from './actions'
import { clientOf } from './hoot'
import { useHoot } from './store'
import {
  changeConversation,
  conversationOf,
  newConversation,
  newKey,
  openCard,
  type WriterCard,
} from './writer'

/** What the phone does with a computer's tasks, and with the agent that writes its issues. */

/** Shows an issue's page: what it is, and what starts or resumes its agent. */
export function showIssue(computerId: string, issueId: number): void {
  router.push({
    pathname: '/[computer]/issue/[issue]',
    params: { computer: computerId, issue: String(issueId) },
  })
}

/** Opens a task: its agent's session while one is open, else its issue's page. */
export function openTask(computerId: string, item: WorkItem): void {
  if (item.sessionId !== null) showSession(computerId, item.sessionId)
  else showIssue(computerId, item.issue.id)
}

/**
 * Starts the agent a queued issue waits for, or another, in a worktree of
 * its own on the computer; with `show`, the page of its session shows.
 */
export async function startTask(
  computerId: string,
  issueId: number,
  { show, agentId }: { show: boolean; agentId?: string },
): Promise<void> {
  const client = clientOf(computerId)
  if (client === undefined) return
  const result = await client.startIssue(issueId, startingSize(), agentId)
  if (show) afterStart(computerId, result, messages().phone.couldNotStartAgent)
  else if (!result.ok) Alert.alert(messages().phone.couldNotStartAgent, result.message)
}

/** Opens a task's saved session again, continuing its agent's conversation. */
export function resumeTask(computerId: string, savedId: string): Promise<void> {
  return openSaved(computerId, savedId)
}

/** An issue to make, as the phone writes it. */
export interface IssueFields {
  title: string
  description: string
  priority: IssuePriority
  projectId: number
  branch: string | null
}

/** Makes an issue on the computer and adds it to the queue for an agent; its id, or `null` when that failed. */
export async function addToQueue(
  computerId: string,
  fields: IssueFields,
  agentId: string,
): Promise<number | null> {
  const client = clientOf(computerId)
  if (client === undefined) return null
  const created = await client.createIssue({
    projectId: fields.projectId,
    title: fields.title.trim(),
    description: fields.description.trim(),
    status: 'todo',
    priority: fields.priority,
    ...(fields.branch === null ? {} : { branch: fields.branch }),
  })
  if (!created.ok) {
    Alert.alert(messages().phone.couldNotAddIssue, created.message)
    return null
  }
  const queued = await client.enqueue(created.issue.id, agentId)
  if (!queued.ok) {
    Alert.alert(messages().phone.couldNotQueue, queued.message)
    return null
  }
  return created.issue.id
}

/** Takes an issue out of the queue; it stays an issue. */
export async function removeFromQueue(computerId: string, issueId: number): Promise<void> {
  const result = await clientOf(computerId)?.dequeue(issueId)
  if (result !== undefined && !result.ok) {
    Alert.alert(messages().tasks.couldNotChangeQueue, result.message)
  }
}

/** Queues an issue for another agent. */
export async function setTaskAgent(
  computerId: string,
  issueId: number,
  agentId: string,
): Promise<void> {
  const result = await clientOf(computerId)?.setQueuedAgent(issueId, agentId)
  if (result !== undefined && !result.ok) {
    Alert.alert(messages().tasks.couldNotChangeQueue, result.message)
  }
}

/**
 * The agent that writes a computer's issues, as its Tasks page picks it:
 * its default agent, else the first, of those that can (see
 * `writesIssues`); `null` without any.
 */
export function writerAgentOf(agents: readonly Agent[] | null): Agent | null {
  const writers = (agents ?? []).filter(({ harness }) => writesIssues(harness))
  return writers.find((agent) => agent.isDefault) ?? writers[0] ?? null
}

/** The text of a card, as the agent is told of the issue being talked about. */
function cardText(card: WriterCard): ChatIssueText {
  return {
    title: card.title,
    projectId: card.projectId,
    priority: card.priority,
    branch: card.branch,
    description: card.description,
  }
}

/** What the agent made of a turn, in the conversation: what it said, or the issue it wrote. */
function take(computerId: string, outcome: ChatOutcome, talkedAbout: WriterCard | null): void {
  if (outcome.kind === 'stopped') return
  if (outcome.kind === 'reply') {
    changeConversation(computerId, (conversation) => ({
      entries: [...conversation.entries, { key: newKey(), kind: 'agent', text: outcome.text }],
    }))
    return
  }
  const { issue } = outcome
  changeConversation(computerId, (conversation) => {
    const card: WriterCard =
      talkedAbout === null
        ? { ...issue, id: newKey(), queued: null, adding: false }
        : {
            ...talkedAbout,
            ...issue,
            // Without one written, it keeps the one it had.
            branch: issue.branch ?? talkedAbout.branch,
          }
    // The card comes to rest under what was said about it.
    const others = conversation.entries.filter(
      (entry) => !(entry.kind === 'card' && entry.card.id === card.id),
    )
    return { entries: [...others, { key: newKey(), kind: 'card', card }] }
  })
}

/** Tells the agent that writes the computer's issues what was said, and shows what it makes of it. */
export async function say(computerId: string, text: string): Promise<void> {
  const said = text.trim()
  const client = clientOf(computerId)
  const view = useHoot.getState().views[computerId]
  const conversation = conversationOf(computerId)
  if (said === '' || client === undefined || view === undefined || conversation.working !== null) {
    return
  }
  const talkedAbout = openCard(conversation)
  changeConversation(computerId, () => ({
    entries: [...conversation.entries, { key: newKey(), kind: 'user', text: said }],
    working: { kind: 'thinking' },
  }))
  const writer = writerAgentOf(view.agents)
  const answer =
    writer === null
      ? { ok: false as const, message: messages().phone.setUpAgentOn(view.name) }
      : await client.sendIssueChat({
          conversation: conversation.id,
          // While an issue is talked about, the project is its own.
          picked: talkedAbout === null ? conversation.projectId : null,
          agentId: writer.id,
          text: said,
          draft: talkedAbout === null ? null : cardText(talkedAbout),
          attachments: [],
        })
  // A new conversation was started meanwhile: the answer belongs to none.
  if (conversationOf(computerId).id !== conversation.id) return
  changeConversation(computerId, () => ({ working: null }))
  if (answer.ok) take(computerId, answer.value, talkedAbout)
  else
    changeConversation(computerId, (current) => ({
      entries: [...current.entries, { key: newKey(), kind: 'error', text: answer.message }],
    }))
}

/** Stops what the agent does in the conversation. */
export function stopSaying(computerId: string): void {
  const conversation = conversationOf(computerId)
  if (conversation.working !== null) clientOf(computerId)?.stopIssueChat(conversation.id)
}

/** Starts a new conversation, with the project picked kept. */
export function startOver(computerId: string): void {
  const conversation = conversationOf(computerId)
  const client = clientOf(computerId)
  if (conversation.working !== null) client?.stopIssueChat(conversation.id)
  client?.forgetIssueChat(conversation.id)
  changeConversation(computerId, () => ({
    ...newConversation(),
    projectId: conversation.projectId,
  }))
}

/** Picks the project the agent is told the next issue is about. */
export function pickWriterProject(computerId: string, projectId: number): void {
  changeConversation(computerId, () => ({ projectId }))
}

/** Changes a card of the conversation, as its chips do. */
export function changeCard(
  computerId: string,
  cardId: number,
  change: Partial<Pick<WriterCard, 'priority' | 'projectId' | 'queued' | 'adding'>>,
): void {
  changeConversation(computerId, (conversation) => ({
    entries: conversation.entries.map((entry) =>
      entry.kind === 'card' && entry.card.id === cardId
        ? { ...entry, card: { ...entry.card, ...change } }
        : entry,
    ),
  }))
}

/** Adds a card's issue to the queue, for an agent. */
export async function queueCard(computerId: string, card: WriterCard, agent: Agent): Promise<void> {
  if (card.queued !== null || card.adding || card.projectId === null) return
  changeCard(computerId, card.id, { adding: true })
  const issueId = await addToQueue(
    computerId,
    {
      title: card.title,
      description: card.description,
      priority: card.priority,
      projectId: card.projectId,
      branch: card.branch,
    },
    agent.id,
  )
  changeCard(computerId, card.id, {
    adding: false,
    queued: issueId === null ? null : { issueId, harness: agent.harness },
  })
}
