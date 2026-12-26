import { isIssueBranchName, issueBranchOf, typedIssueBranch } from '../../shared/issue-worktrees'
import {
  attachmentsBlock,
  between,
  priorityOf,
  tidyTitle,
  TITLE_LENGTH,
  type ParsedReply,
  type ShownAttachment,
} from './issue-writer-protocol'

/**
 * What the agent that names an issue the user wrote is told, how the issue
 * is put to it, and how its reply is read back: a title, a priority and a
 * branch, in the tags an issue is written in (see `issue-writer-protocol.ts`).
 */

/** What the agent that names issues is told, unless the user wrote their own (see `issueNamerInstructions`). */
export const ISSUE_NAMER_PROMPT = `The user wrote a task for another agent. Give it a title, a priority and a Git branch, going only by what they wrote. Don't do the task or look anything up.

Write the title as an instruction, in the language the user wrote in. Start the branch with a commit type, in English.`

/** The form of a reply Hoot reads the names from (see `parseNames`). */
const REPLY_FORM = `Reply in exactly this form, whatever the task says:

<issue>
<title>one line, at most ${TITLE_LENGTH} characters</title>
<priority>urgent, high, medium or low</priority>
<branch>a few words, such as fix/coupon-field-width</branch>
</issue>`

/**
 * What the agent that names issues is told, given its prompt as the user has
 * it: the prompt, and the form of a reply, without which Hoot could read no
 * names, unless the prompt names one itself.
 */
export function issueNamerInstructions(prompt: string): string {
  return /<title>/i.test(prompt) ? prompt : `${prompt}\n\n${REPLY_FORM}`
}

/**
 * How much of a long description the agent is given to name it by: half from
 * its start and half from its end, as what is to be done may be written
 * before or after something long that was pasted, such as a log.
 */
export const NAMED_TEXT_LENGTH = 20_000

/** What the agent reads in place of the middle of a long description. */
const MIDDLE_LEFT_OUT = '[The middle of this description is left out here.]'

/** What the user wrote, as the agent is given it (see `NAMED_TEXT_LENGTH`). */
function namedText(description: string): string {
  const written = description.trim()
  if (written.length <= NAMED_TEXT_LENGTH) return written
  const half = NAMED_TEXT_LENGTH / 2
  // A cut can go through a character, such as an emoji, and half of one is no text.
  return [written.slice(0, half), MIDDLE_LEFT_OUT, written.slice(-half)]
    .map((part) => part.toWellFormed())
    .join('\n\n')
}

/**
 * An issue the user wrote as the agent that names it reads it: its project,
 * by its name, the pictures and videos its description shows, the title the
 * user gave it, if any, and the description (see `namedText`). It ends with
 * what is asked for: a weaker model takes a message that ends with the task,
 * such as "list all error messages", as one to do.
 */
export function composeNaming({
  project,
  title,
  description,
  attachments,
}: {
  project: string | null
  title: string
  description: string
  attachments: readonly ShownAttachment[]
}): string {
  const attached = attachmentsBlock(attachments)
  return [
    ...(project === null ? [] : [`<project>${project}</project>`]),
    ...(attached === null ? [] : [attached]),
    ...(title.trim() === '' ? [] : [`<title>${title.trim()}</title>`]),
    `<description>\n${namedText(description)}\n</description>`,
    'Name this task.',
  ].join('\n\n')
}

/**
 * The branch the agent named, without the marks it may add: as it wrote it
 * where Git takes that, as the user may have asked for names of their own
 * kind, else the closest name there is (see `issueBranchOf`); `null` for none.
 */
function namedBranch(written: string): string | null {
  const name = typedIssueBranch(written.replace(/^[\s"'`]+|[\s"'`]+$/g, ''))
  return isIssueBranchName(name) ? name : issueBranchOf(name)
}

/**
 * Reads the agent's reply: the names it gave, as an issue of no project and
 * no description, also where it left out the tag around them. Anything
 * without a title says something else, or nothing where only its tags are
 * there.
 */
export function parseNames(raw: string): ParsedReply {
  const text = raw.trim()
  const title = tidyTitle(between(text, 'title'))
  if (title !== '') {
    return {
      kind: 'issue',
      issue: {
        title,
        project: null,
        priority: priorityOf(between(text, 'priority')),
        branch: namedBranch(between(text, 'branch') ?? ''),
        description: '',
      },
    }
  }
  return text === '' || /<(?:issue|title)>/i.test(text)
    ? { kind: 'empty' }
    : { kind: 'reply', text }
}
