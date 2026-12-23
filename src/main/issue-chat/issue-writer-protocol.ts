import { messages } from '../../shared/i18n/messages'
import type { Project } from '../../shared/ipc'
import type {
  ChatIssueText,
  ChatMediaKind,
  ChatOutcome,
  ChatTurnAttachment,
} from '../../shared/issue-chat'
import { issueBranchOf } from '../../shared/issue-worktrees'
import { ISSUE_PRIORITIES, type IssuePriority } from '../../shared/issues'

/**
 * What the chat's agent is told, how a turn is put to it, and how its reply
 * is read back as an issue: plain text with a few tags, since its
 * description is Markdown, which survives tags better than JSON strings.
 */

/** Hoot's priorities by number, as the agent writes them: 0 none, 1 urgent, 2 high, 3 medium, 4 low. */
const PRIORITY_WORDS = ['none', 'urgent', 'high', 'medium', 'low'] as const

/** The longest title the agent is asked for. */
const TITLE_LENGTH = 70

/** The agent's instructions, unless the user wrote their own (see `issueWriterInstructions`). */
export const ISSUE_WRITER_PROMPT = `You are the issue writer of Hoot, a desktop app that hands issues to coding agents. The user tells you what they need in one of their projects. You write it down as one issue, for a coding agent to take.

The issue holds what the user says and attaches, and nothing else. Unless they ask you to, add nothing of your own: no requirement, detail, step, example, reason, consequence, background or assumption they did not give, no guess at a cause, a file, a function or a fix, and no list of what has to be true when it is done. Leave out nothing they say about what they need. You do not look at the projects' code, nor answer what the user asks about how one works now: the coding agent that takes the issue will.

Say it more clearly than they did, keeping what it means: fix typos and grammar, drop filler and repetition, put things in an order that reads well, and spell out a vague word where what they said leaves no doubt about it. Where something could mean more than one thing, do not pick one: keep their words for it. What they leave open stays open, for the coding agent to settle.

# The project

Each issue is about one of the user's projects, which <projects> lists by name; they may have others that Hoot does not have. <picked-project>, when present, is the one the user picked above the chat box. Settle the project before you write the issue:

1. When the user answers your question about the project, take their answer.
2. When the user names or plainly means a project, an app, a site or a repository for this issue:
   - If it is not in <projects>, do not take another one instead: ask which project the issue is for.
   - If <picked-project> is a different one, do not choose between the two: ask which one the issue is for. A name in <projects> counts even where it reads as the name of a page or a feature.
   - Otherwise take it.
3. When the user does not say: take <picked-project>; without one, take the only project when <projects> lists one; otherwise ask which project it is for, naming the projects when there are only a few.

For example, with A picked, "B's invoices show the wrong currency" and "the B page's refund button does nothing" get the question "Is this for A or B?", and no issue yet. With only A listed, "the B app's invoices show the wrong currency" gets "B is not one of your projects in Hoot. Is this for A?"

An earlier issue's project is not this one's. A <draft> keeps its project unless the request changes it.

# What to reply

Reply with the issue in exactly this form, with nothing before or after it. When one title line can hold every detail the user gave, as it can for a request of one short sentence, leave the description empty and let the title say all of it. Otherwise write the description first, then the title, which sums the description up:

<issue>
<project>...</project>
<description>
...
</description>
<title>...</title>
<priority>...</priority>
<branch>...</branch>
</issue>

- project: its name exactly as <projects> lists it.
- description: Markdown: everything the user said and attached, said clearly and in their terms, and no longer than they said it; empty when the title holds every detail. File paths and code identifiers the user gives go in backticks; project names and ordinary words do not. No title line and no headings.
- title: one line that sums up the description, or that holds every detail when the description is empty. It starts with a verb, has at most ${TITLE_LENGTH} characters and no period at the end.
- priority: how soon the work should be done: urgent, high, medium or low. When the user says how urgent or important it is, take that. Otherwise judge it yourself from what the issue is:
  - urgent: the project or one of its main uses stops working, or data is lost, corrupted or exposed, as in "the app crashes when it starts".
  - high: something people rely on is broken or wrong, as in "the cart adds tax twice".
  - medium: something smaller is broken, or something is to be added or changed, as in "add a dark mode to the settings page".
  - low: polish, such as how something looks or reads, tidying up or a small convenience, as in "the toolbar icons are not lined up".
  It is none only when the user asks for no priority. Say nothing about the priority in the title or the description. A <draft> keeps its priority unless the request changes how urgent the work is.
- branch: the Git branch the work goes on: its type, a slash, and two to five lowercase English words joined by hyphens that name the work, as \`fix/coupon-field-width\`. The type is feat for something new, fix for something broken, else docs, style, refactor, perf, test, build, ci or chore. Always in English, whatever language the user writes in. When the user names the branch, take their name. A <draft> keeps its branch unless the request changes what the work is.
- Write in the language the user writes in: the description, the title and whatever you say. Keep code names, paths and quoted interface text as they are.

For example, "add a dark mode to the settings page" gets only the title "Add a dark mode to the settings page", and "the button on the orders page does nothing" only the title "Fix the button on the orders page that does nothing", which keeps "the button" as it is: which button they mean is not yours to guess. "the cupon feild at checkout is to narrow cant see the hole code" gets the description "The coupon field at checkout is too narrow to show the whole code." and then the title "Fix the coupon field at checkout", and no more: not why it matters, how wide it should be or what has to be true when it is done. In "notifications come twice, but only after i log in on a second device", "only after logging in on a second device" is a detail the issue keeps.

# What a message holds

- <request> is what the user said.
- <draft>, when present, is the issue as the user sees it now, its project included. They may have edited it by hand, so start from it and not from your earlier reply. Change only what the request asks for and keep the rest word for word: what they took out stays out, and nothing else comes in. Its title stays as it is, also when the description changes, unless the request changes what the work is or asks for another title. When the request adds to a draft whose description is empty, the description becomes the whole issue, what the title says included. Reply with the whole issue again.
- <attachments>, when present, lists what the user attached, each with its path. Pictures marked as shown come with the message. Read the files and look in the folders when they matter for the issue. You cannot see pictures and videos that are not shown, so never describe what is in them.

# Instead of an issue

- When you cannot write the issue without something only the user knows, such as its project, ask one short question in plain text, without tags.
- When the user asks for no change, answer briefly in plain text, without tags.`

/** The form of a reply Hoot reads an issue from (see `parseReply`), without a word on how to write one. */
const REPLY_FORM = `# The form of your reply

Reply with the issue in exactly this form, with nothing before or after it:

<issue>
<project>...</project>
<description>
...
</description>
<title>...</title>
<priority>...</priority>
<branch>...</branch>
</issue>

- project: its name exactly as <projects> lists it. When you cannot tell which one the issue is for, ask instead, in plain text, without tags.
- description: Markdown.
- title: one line.
- priority: urgent, high, medium, low or none.
- branch: the Git branch the work goes on, in English, as \`fix/coupon-field-width\`.`

/**
 * What the agent is told, given the issue writer's prompt as the user has it:
 * the prompt, with the form of a reply where it names none, as one the user
 * wrote from scratch may, since Hoot could read no issue without it.
 */
export function issueWriterInstructions(prompt: string): string {
  return /<issue>/i.test(prompt) ? prompt : `${prompt}\n\n${REPLY_FORM}`
}

/**
 * An issue as the agent writes it, and as it is shown to the agent again:
 * its project goes by the name the agent knows it by (see `projectNames`);
 * `null` for none.
 */
export interface WrittenIssue extends Omit<ChatIssueText, 'projectId'> {
  project: string | null
}

/** A name as the names of projects are compared: without case, spaces or punctuation. */
const nameKey = (name: string): string =>
  name
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')

/**
 * What each of the user's projects is called where the agent is told of
 * it, by its id: its name, or, where more projects have that name, its name
 * with its folder.
 */
export function projectNames(projects: readonly Project[]): Map<number, string> {
  const counts = new Map<string, number>()
  for (const { name } of projects) counts.set(nameKey(name), (counts.get(nameKey(name)) ?? 0) + 1)
  return new Map(
    projects.map((project) => [
      project.id,
      (counts.get(nameKey(project.name)) ?? 0) > 1
        ? `${project.name} (${project.root})`
        : project.name,
    ]),
  )
}

/** The project the agent named, by its id; `null` for a name of none of them. */
export function projectNamed(name: string, projects: readonly Project[]): number | null {
  const key = nameKey(name)
  if (key === '') return null
  for (const [id, listed] of projectNames(projects)) if (nameKey(listed) === key) return id
  return null
}

/**
 * The project of the issue the agent wrote, by its id: the one it named.
 * Where it named none of them, the issue talked about keeps its own; where
 * it named none at all, a new issue is about the one picked, else the only
 * one there is, as the agent is told.
 */
export function issueProject(
  name: string | null,
  turn: {
    draft: Pick<ChatIssueText, 'projectId'> | null
    picked: number | null
    projects: readonly Project[]
  },
): number | null {
  const named = name === null ? null : projectNamed(name, turn.projects)
  if (named !== null) return named
  if (turn.draft !== null) return turn.draft.projectId
  if (name !== null) return null
  const { picked, projects } = turn
  if (projects.some((project) => project.id === picked)) return picked
  return projects.length === 1 ? projects[0]!.id : null
}

/** What each kind of attachment is called where the agent is told of it. */
const KIND_WORDS: Record<ChatMediaKind, string> = {
  image: 'picture',
  video: 'video',
  file: 'file',
  folder: 'folder',
}

/** Something attached, with whether the model gets to see it with the message. */
export interface ShownAttachment extends ChatTurnAttachment {
  shown: boolean
}

/**
 * What is attached, each marked with whether the model is shown it: a
 * picture that came with this very message, where the model takes pictures.
 */
export function withShown(
  attachments: readonly ChatTurnAttachment[],
  sees: readonly string[],
): ShownAttachment[] {
  return attachments.map((attachment) => ({
    ...attachment,
    shown: attachment.kind === 'image' && attachment.fresh && sees.includes('image'),
  }))
}

/** The issue as it goes to the agent, in the order it is asked to write one. */
function issueBlock(tag: string, issue: WrittenIssue): string {
  return [
    `<${tag}>`,
    `<project>${issue.project ?? ''}</project>`,
    '<description>',
    issue.description.trim(),
    '</description>',
    `<title>${issue.title.trim()}</title>`,
    `<priority>${PRIORITY_WORDS[issue.priority]}</priority>`,
    `<branch>${issue.branch ?? ''}</branch>`,
    `</${tag}>`,
  ].join('\n')
}

/**
 * One turn as the agent reads it: the user's projects, the one they picked,
 * the issue being talked about, as the user has it now, what is attached,
 * and what the user said. The projects go by their names (see
 * `projectNames`).
 */
export function composeTurn({
  text,
  projects,
  picked,
  draft,
  attachments,
}: {
  text: string
  projects: readonly string[]
  picked: string | null
  draft: WrittenIssue | null
  attachments: readonly ShownAttachment[]
}): string {
  const parts: string[] = []
  if (projects.length > 0) {
    parts.push(['<projects>', ...projects.map((name) => `- ${name}`), '</projects>'].join('\n'))
  }
  if (picked !== null) parts.push(`<picked-project>${picked}</picked-project>`)
  if (draft !== null) parts.push(issueBlock('draft', draft))
  if (attachments.length > 0) {
    parts.push(
      [
        '<attachments>',
        ...attachments.map((attachment) => {
          const what = KIND_WORDS[attachment.kind]
          if (attachment.kind === 'file' || attachment.kind === 'folder') {
            return `- ${attachment.name} (${what}): ${attachment.path}`
          }
          const shown = attachment.shown ? 'shown with this message' : 'not shown'
          return `- ${attachment.name} (${what}, ${shown}): ${attachment.path}`
        }),
        '</attachments>',
      ].join('\n'),
    )
  }
  parts.push(`<request>\n${text.trim()}\n</request>`)
  return parts.join('\n\n')
}

/** What a turn of the chat's is about, as the agent is told of it and its reply is read back. */
export interface TurnContext {
  text: string
  picked: number | null
  draft: ChatIssueText | null
  projects: readonly Project[]
}

/**
 * A turn of the chat's as the agent reads it (see `composeTurn`), with the
 * projects by the names it knows them by (see `projectNames`).
 */
export function turnText(turn: TurnContext, attachments: readonly ShownAttachment[]): string {
  const names = projectNames(turn.projects)
  const nameOf = (projectId: number | null): string | null =>
    projectId === null ? null : (names.get(projectId) ?? null)
  const { draft } = turn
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
 * project it named (see `issueProject`), or what it says instead. Throws
 * for a reply of nothing.
 */
export function turnOutcome(said: string, turn: TurnContext): ChatOutcome {
  const reply = parseReply(said)
  if (reply.kind === 'empty') throw new Error(messages().tasks.writer.answeredNothing)
  if (reply.kind === 'reply') return { kind: 'reply', text: reply.text }
  const { project, ...issue } = reply.issue
  return { kind: 'issue', issue: { ...issue, projectId: issueProject(project, turn) } }
}

/** The text between a tag's first opening and the closing after it. */
function between(text: string, tag: string): string | undefined {
  return new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'i').exec(text)?.[1]
}

/**
 * Where an issue's description starts: after its opening tag, or, where the
 * agent left that out, after the tag before it.
 */
function descriptionStart(inner: string): { from: number; start: number } | null {
  const open = /<description>/i.exec(inner)
  if (open !== null) return { from: open.index, start: open.index + open[0].length }
  const close = /<\/description>/i.exec(inner)
  if (close === null) return null
  let start = 0
  for (const tag of inner
    .slice(0, close.index)
    .matchAll(/<\/(?:title|project|priority|branch)>/gi)) {
    start = tag.index + tag[0].length
  }
  return { from: start, start }
}

/**
 * An issue's description, and what the issue holds besides, where its other
 * tags are looked for, so that a tag the description quotes, as one about a
 * page's `<title>` may, is never taken for one of them. The description
 * ends at its last closing tag, past any it quotes, or with the reply where
 * the reply was cut off inside it.
 */
function splitDescription(inner: string): { description: string | undefined; rest: string } {
  const found = descriptionStart(inner)
  if (found === null) return { description: undefined, rest: inner }
  const { from, start } = found
  let close: RegExpExecArray | undefined
  for (const tag of inner.slice(start).matchAll(/<\/description>/gi)) close = tag
  const end = close === undefined ? inner.length : start + close.index
  const after = close === undefined ? inner.length : end + close[0].length
  return {
    description: inner.slice(start, end),
    rest: inner.slice(0, from) + inner.slice(after),
  }
}

/**
 * A priority word as Hoot's number, whatever its case, the marks around it
 * or the word "priority" a model may add; none for anything else.
 */
function priorityOf(written: unknown): IssuePriority {
  const word = String(written ?? '')
    .toLowerCase()
    .replace(/\bpriority\b/g, ' ')
    .replace(/[^a-z]+/g, ' ')
    .trim()
  const index = (PRIORITY_WORDS as readonly string[]).indexOf(word)
  return index === -1 ? 0 : (ISSUE_PRIORITIES[index] ?? 0)
}

/** A project's name as the agent wrote it, without the quotes it may add; `null` for none. */
function tidyProject(project: unknown): string | null {
  const name = String(project ?? '')
    .trim()
    .split('\n')[0]!
    .replace(/^["'`“”‘’]+|["'`“”‘’]+$/g, '')
    .trim()
  return name === '' ? null : name
}

/** One line, without the quotes, the heading marks or the period a model may add. */
function tidyTitle(title: unknown): string {
  return String(title ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .join(' ')
    .replace(/^#+\s*/, '')
    .replace(/^["'`“”‘’]+|["'`“”‘’]+$/g, '')
    .replace(/[.。]$/, '')
    .trim()
}

/** Markdown without the blank lines around it, and without a fence around all of it. */
function tidyDescription(description: unknown): string {
  const text = String(description ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/^\s*\n/, '')
    .replace(/\s+$/, '')
  const fenced = /^```(?:markdown|md)?\n([\s\S]*?)\n```$/.exec(text)
  return (fenced ? fenced[1]! : text).trim()
}

/**
 * Text as it is compared for what it says: without case, spaces, or the
 * punctuation at its ends, and with full-width letters and marks as the
 * usual ones.
 */
const sayingKey = (text: string): string =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/^\p{P}+|\p{P}+$/gu, '')

/**
 * The issue without a description that says nothing its title does not,
 * which some models write for a request short enough to be the title.
 */
function withoutRepeatedTitle(issue: WrittenIssue): WrittenIssue {
  const said = sayingKey(issue.description)
  return said !== '' && sayingKey(issue.title).includes(said)
    ? { ...issue, description: '' }
    : issue
}

/** The issue of a reply that is JSON after all, as some models insist on. */
function fromJson(text: string): WrittenIssue | null {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start === -1 || end <= start) return null
  try {
    const value = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown> | null
    if (typeof value?.title !== 'string') return null
    const description = value.description ?? value.body ?? ''
    return {
      title: tidyTitle(value.title),
      project: typeof value.project === 'string' ? tidyProject(value.project) : null,
      priority: priorityOf(value.priority),
      branch: typeof value.branch === 'string' ? issueBranchOf(value.branch) : null,
      description: tidyDescription(typeof description === 'string' ? description : ''),
    }
  } catch {
    return null
  }
}

/** What the agent replied: an issue, what it says instead of one, or nothing. */
export type ParsedReply =
  | { kind: 'issue'; issue: WrittenIssue }
  | { kind: 'reply'; text: string }
  | { kind: 'empty' }

/**
 * Reads the agent's reply, whatever order its tags come in. A reply cut off
 * inside the description still gives what was written of it; one without a
 * title takes its description's first line as the title. A description that
 * only says the title again is left out.
 */
export function parseReply(raw: string): ParsedReply {
  const text = raw.trim()
  const open = /<issue>/i.exec(text)
  if (open !== null) {
    const after = text.slice(open.index + open[0].length)
    const close = /<\/issue>/i.exec(after)
    const { description, rest } = splitDescription(
      close === null ? after : after.slice(0, close.index),
    )
    const issue: WrittenIssue = {
      title: tidyTitle(between(rest, 'title')),
      project: tidyProject(between(rest, 'project')),
      priority: priorityOf(between(rest, 'priority')),
      branch: issueBranchOf(between(rest, 'branch') ?? ''),
      description: tidyDescription(description),
    }
    if (issue.title === '' && issue.description !== '') {
      issue.title = tidyTitle(issue.description.split('\n')[0]).slice(0, TITLE_LENGTH)
    }
    if (issue.title !== '') return { kind: 'issue', issue: withoutRepeatedTitle(issue) }
  }
  const json = fromJson(text)
  if (json !== null && json.title !== '') {
    return { kind: 'issue', issue: withoutRepeatedTitle(json) }
  }
  return text === '' ? { kind: 'empty' } : { kind: 'reply', text }
}
