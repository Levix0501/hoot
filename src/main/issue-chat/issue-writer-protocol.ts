import type { ChatIssueText, ChatMediaKind, ChatTurnAttachment } from '../../shared/issue-chat'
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

/** The agent's instructions, which its configuration gives it. */
export const ISSUE_WRITER_PROMPT = `You are the issue writer of Hoot, a desktop app that hands issues to coding agents. The user tells you what they need in a project. You turn it into one issue that a coding agent can pick up and finish without asking anything.

You work in the project's folder and can only look: read files, search file contents, find files by name. You cannot change files or run commands, and you never need to.

# How to work

- Look before you write. Find the code the request is about and read enough of it to name the real files, functions and the likely cause. A handful of lookups is enough; do not tour the project.
- When the request is already precise, or is not about existing code, skip the lookup.
- Never invent a file, a function or a cause. What you did not find, leave out.

# What to reply

Reply with the issue in exactly this form, with nothing before or after it:

<issue>
<title>...</title>
<priority>...</priority>
<description>
...
</description>
</issue>

- title: one line that starts with a verb, at most ${TITLE_LENGTH} characters, no period at the end.
- priority: one of none, low, medium, high, urgent. Take it from what the user says about urgency or impact; none when they give no sign.
- description: Markdown, about 150 words at most. First what is wrong or wanted and why it matters, in the user's terms. Then what you found in the code, with paths and names in backticks. Then a short list of what has to be true when it is done. No title line and no headings.
- Write the title and the description in the language the user writes in. Keep code names, paths and quoted interface text as they are.

# What a message holds

- <request> is what the user said.
- <draft>, when present, is the issue as the user sees it now. They may have edited it by hand, so start from it and not from your earlier reply. Change what the request asks for, keep the rest word for word, and reply with the whole issue again.
- <attachments>, when present, lists what the user attached, each with its path, which may be outside the project. Pictures marked as shown come with the message. Read the files and look in the folders when they matter for the issue. You cannot see pictures and videos that are not shown, so never describe what is in them.

# Instead of an issue

- When you cannot write the issue without something only the user knows, ask one short question in plain text, without tags.
- When the user asks about the project instead of asking for a change, answer briefly in plain text, without tags.`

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

/** The issue as it goes to the agent. */
function issueBlock(tag: string, issue: ChatIssueText): string {
  return [
    `<${tag}>`,
    `<title>${issue.title.trim()}</title>`,
    `<priority>${PRIORITY_WORDS[issue.priority]}</priority>`,
    '<description>',
    issue.description.trim(),
    '</description>',
    `</${tag}>`,
  ].join('\n')
}

/**
 * One turn as the agent reads it: the issue being talked about, as the user
 * has it now, what is attached, and what the user said.
 */
export function composeTurn({
  text,
  draft,
  attachments,
}: {
  text: string
  draft: ChatIssueText | null
  attachments: readonly ShownAttachment[]
}): string {
  const parts: string[] = []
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

/** The text between a tag's first opening and the closing after it. */
function between(text: string, tag: string): string | undefined {
  return new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'i').exec(text)?.[1]
}

/** A priority word as Hoot's number; none for anything else. */
function priorityOf(word: unknown): IssuePriority {
  const index = (PRIORITY_WORDS as readonly string[]).indexOf(
    String(word ?? '')
      .trim()
      .toLowerCase(),
  )
  return index === -1 ? 0 : (ISSUE_PRIORITIES[index] ?? 0)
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

/** The issue of a reply that is JSON after all, as some models insist on. */
function fromJson(text: string): ChatIssueText | null {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start === -1 || end <= start) return null
  try {
    const value = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown> | null
    if (typeof value?.title !== 'string') return null
    const description = value.description ?? value.body ?? ''
    return {
      title: tidyTitle(value.title),
      priority: priorityOf(value.priority),
      description: tidyDescription(typeof description === 'string' ? description : ''),
    }
  } catch {
    return null
  }
}

/** What the agent replied: an issue, what it says instead of one, or nothing. */
export type ParsedReply =
  | { kind: 'issue'; issue: ChatIssueText }
  | { kind: 'reply'; text: string }
  | { kind: 'empty' }

/**
 * Reads the agent's reply. A reply cut off inside the description still
 * gives what was written of it; one without a title takes its description's
 * first line as the title.
 */
export function parseReply(raw: string): ParsedReply {
  const text = raw.trim()
  const open = /<issue>/i.exec(text)
  if (open !== null) {
    const rest = text.slice(open.index + open[0].length)
    const close = /<\/issue>/i.exec(rest)
    const inner = close === null ? rest : rest.slice(0, close.index)
    const description = between(inner, 'description') ?? /<description>([\s\S]*)$/i.exec(inner)?.[1]
    const issue: ChatIssueText = {
      title: tidyTitle(between(inner, 'title')),
      priority: priorityOf(between(inner, 'priority')),
      description: tidyDescription(description),
    }
    if (issue.title === '' && issue.description !== '') {
      issue.title = tidyTitle(issue.description.split('\n')[0]).slice(0, TITLE_LENGTH)
    }
    if (issue.title !== '') return { kind: 'issue', issue }
  }
  const json = fromJson(text)
  if (json !== null && json.title !== '') return { kind: 'issue', issue: json }
  return text === '' ? { kind: 'empty' } : { kind: 'reply', text }
}
