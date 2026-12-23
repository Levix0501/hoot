import { pasteSafe } from '../shared/browser'
import type { HootBrowserPage, HootConsoleMessage } from '../shared/hoot-cli'
import { en } from '../shared/i18n/en'
import { issueIdentifier, type Issue } from '../shared/issues'
import { PRIORITY_NAMES, STATUS_NAMES } from './names'

// hoot speaks English whatever Hoot shows in: agents read what it prints.
const { priorities, statuses } = en.issues

/** An issue as hoot prints it with `--json`. */
export interface IssueJson {
  /** Such as "#12". */
  identifier: string
  /** Its number, as in its identifier: 12 for #12. */
  number: number
  title: string
  /** Markdown; empty when it has none. */
  description: string
  /** A status name, such as "in-progress". */
  status: string
  /** A priority name, such as "none". */
  priority: string
  /** When it was created, in UTC, in ISO 8601. */
  createdAt: string
  /** When it last became done or canceled, in UTC, in ISO 8601; `null` while it is neither. */
  completedAt: string | null
  /** The branch its worktree is made on; `null` for none, which makes it issue- and its number. */
  branch: string | null
}

export function issueJson(issue: Issue): IssueJson {
  return {
    identifier: issueIdentifier(issue.id),
    number: issue.id,
    title: issue.title,
    description: issue.description,
    status: STATUS_NAMES[issue.status],
    priority: PRIORITY_NAMES[issue.priority],
    createdAt: new Date(issue.createdAt).toISOString(),
    completedAt: issue.completedAt === null ? null : new Date(issue.completedAt).toISOString(),
    branch: issue.branch,
  }
}

/** JSON as hoot prints it: indented, on lines of its own. */
export function jsonText(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`
}

const twoDigits = (value: number) => String(value).padStart(2, '0')

/** A moment in local time, to the minute: "2026-10-12 14:03". */
export function localMinute(time: number): string {
  const date = new Date(time)
  return (
    `${date.getFullYear()}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())} ` +
    `${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}`
  )
}

/**
 * An issue as `hoot issue view` prints it: its identifier and title; its
 * status, priority and creation time; and its description as it is saved,
 * after a blank line, when it has one.
 */
export function issueText(issue: Issue): string {
  const lines = [
    `${issueIdentifier(issue.id)} ${issue.title}`,
    [
      statuses[issue.status],
      priorities[issue.priority],
      `Created ${localMinute(issue.createdAt)}`,
    ].join(' · '),
  ]
  let text = `${lines.join('\n')}\n`
  if (issue.description !== '') {
    text += `\n${issue.description}`
    if (!issue.description.endsWith('\n')) text += '\n'
  }
  return text
}

/**
 * Issues as `hoot issue list` prints them, one line each, in columns: the
 * identifier, the status, the priority and the title.
 */
export function issueListText(issues: readonly Issue[]): string {
  const rows = issues.map((issue) => ({
    identifier: issueIdentifier(issue.id),
    status: statuses[issue.status],
    priority: priorities[issue.priority],
    title: issue.title,
  }))
  const width = (column: 'identifier' | 'status' | 'priority') =>
    Math.max(0, ...rows.map((row) => row[column].length))
  const identifierWidth = width('identifier')
  const statusWidth = width('status')
  const priorityWidth = width('priority')
  return rows
    .map(
      (row) =>
        `${row.identifier.padEnd(identifierWidth)}  ${row.status.padEnd(statusWidth)}  ` +
        `${row.priority.padEnd(priorityWidth)}  ${row.title}\n`,
    )
    .join('')
}

/** Text of a page's on one line, safe for a terminal (see `pasteSafe`). */
function safeLine(text: string): string {
  return pasteSafe(text).replaceAll('\n', ' ')
}

/**
 * A page beside the session as hoot's browser commands print it: its
 * address; its title, when it has one; and, on lines of their own, why it
 * could not be opened, or the error status the server answered it with, and
 * whether it still loads. What the page gives is printed safe for a
 * terminal (see `pasteSafe`), as is all it logs.
 */
export function browserPageText(page: HootBrowserPage): string {
  const lines = [safeLine(page.url)]
  if (page.title !== '') lines.push(safeLine(page.title))
  if (page.failure !== null) lines.push(safeLine(`It could not be opened: ${page.failure}`))
  else if (page.status !== null) lines.push(safeLine(`The server answered ${page.status}.`))
  if (page.loading) lines.push('It is still loading.')
  return `${lines.join('\n')}\n`
}

/**
 * What a page logged, as `hoot browser console` prints it, oldest first:
 * each message's level, how many times in a row it was logged when more
 * than once, and where; then the message, indented. First how many earlier
 * ones are left out, if any; without messages, that there are none, of
 * errors and warnings or with `all` of any level.
 */
export function consoleText(
  messages: readonly HootConsoleMessage[],
  earlier: number,
  all: boolean,
): string {
  if (messages.length === 0 && earlier === 0) {
    return all
      ? 'The page logged nothing since it loaded.\n'
      : 'The page logged no errors or warnings since it loaded.\n'
  }
  const lines: string[] = []
  if (earlier > 0) {
    lines.push(`${earlier} earlier ${earlier === 1 ? 'message is' : 'messages are'} left out.`)
  }
  for (const { level, text, source, count } of messages) {
    const times = count > 1 ? ` (${count} times)` : ''
    lines.push(`${level}${times}${source === null ? '' : `  ${safeLine(source)}`}`)
    for (const line of pasteSafe(text).split('\n')) lines.push(line === '' ? '' : `  ${line}`)
  }
  return `${lines.join('\n')}\n`
}
