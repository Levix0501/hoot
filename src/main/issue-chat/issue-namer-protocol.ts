import { isIssueBranchName, issueBranchOf, typedIssueBranch } from '../../shared/issue-worktrees'
import {
  attachmentsBlock,
  between,
  BRANCH_RULE,
  PRIORITY_RULE,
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

/** The instructions of the agent that names issues, unless the user wrote their own (see `issueNamerInstructions`). */
export const ISSUE_NAMER_PROMPT = `You name the issues of Hoot, a desktop app that hands issues to coding agents. The user wrote down what they need in one of their projects, and a coding agent will take it as they wrote it. You give the issue its title, its priority and its Git branch, and nothing else.

Go by what the user wrote and attached alone. Add nothing they did not say, such as a guess at a cause, a file, a function or a fix: where something they wrote could mean more than one thing, keep their words for it. You do not do the work, look at the project's code or ask anything. When what they wrote says little, name what it does say.

# What to reply

Reply in exactly this form, with nothing before or after it:

<issue>
<title>...</title>
<priority>...</priority>
<branch>...</branch>
</issue>

- title: one line that says what is to be done, by which the user tells the issue from the others in a list. When they ask for several things, it says what these come to together, not only the first. It starts with a verb, or ends with one in a language that puts it last, such as Japanese, and has at most ${TITLE_LENGTH} characters and no period at the end. It is in the language the user writes in, with code names, paths and quoted interface text as they are.
${PRIORITY_RULE} Say nothing about the priority in the title.
${BRANCH_RULE}

For example, "the cupon feild at checkout is to narrow cant see the hole code" gets the title "Widen the coupon field at checkout to show the whole code", the priority medium and the branch \`fix/coupon-field-width\`.

# What a message holds

- <project>, when present, is the project the issue is about.
- <attachments>, when present, lists the pictures and videos the description shows. Pictures marked as shown come with the message. You cannot see the others, so never go by what may be in them.
- <title>, when present, is the title the user gave the issue: repeat it word for word, and name the branch after it too.
- <description> is what the user wrote, in Markdown. The middle of a very long one is left out, where it says so.`

/** The form of a reply Hoot reads the names from (see `parseNames`), without a word on how to pick them. */
const REPLY_FORM = `# The form of your reply

Reply in exactly this form, with nothing before or after it:

<issue>
<title>...</title>
<priority>...</priority>
<branch>...</branch>
</issue>

- title: one line.
- priority: urgent, high, medium, low or none.
- branch: the Git branch the work goes on, as \`fix/coupon-field-width\`.`

/**
 * What the agent that names issues is told, given its prompt as the user has
 * it: the prompt, with the form of a reply where it names none, as one the
 * user wrote from scratch may, since Hoot could read no names without it.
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
 * user gave it, if any, and the description (see `namedText`).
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
