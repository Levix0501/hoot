import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { Command, CommanderError, InvalidArgumentError, Option } from 'commander'
import { isHtmlFileLink, isLoopbackLink, pasteSafe, typedAddress } from '../shared/browser'
import {
  MODEL_EVENT,
  MODEL_SWITCH_EVENT,
  REPORTED_EVENTS,
  HOOT_ENV,
  MAX_PROMPT_LENGTH,
  pageFailureText,
  type HookEventReport,
  type HootBrowserPage,
} from '../shared/hoot-cli'
import {
  ISSUE_DESCRIPTION_MAX_LENGTH,
  ISSUE_TITLE_MAX_LENGTH,
  isIssueOpen,
  issueIdentifier,
  issueTitle,
  listOrder,
} from '../shared/issues'
import { CliError, HootClient } from './client'
import {
  browserPageText,
  consoleText,
  issueJson,
  issueListText,
  issueText,
  jsonText,
} from './format'
import { PRIORITY_NAME_LIST, STATUS_NAME_LIST, priorityNamed, statusNamed } from './names'

/** What hoot works with: its environment, its output, and the files it reads. */
export interface CliIo {
  env: Readonly<Record<string, string | undefined>>
  /** Writes to standard output. */
  write(text: string): void
  /** Writes to standard error. */
  writeError(text: string): void
  /** All of standard input. */
  readStdin(): Promise<Uint8Array>
  readFile(path: string): Promise<Uint8Array>
  /** When hoot started, in milliseconds since the Unix epoch. */
  startedAt: number
}

/**
 * The number of an issue as given on the command line, in decimal digits as
 * given, from an identifier, such as "#12", or a number, such as "12";
 * `null` for anything else.
 */
export function issueNumberDigits(text: string): string | null {
  return /^#?(\d+)$/.exec(text)?.[1] ?? null
}

/** The number of an issue given on the command line, or a `CliError` when it is not one. */
function givenIssue(text: string): string {
  const digits = issueNumberDigits(text)
  if (digits === null) {
    throw new CliError(
      `"${text}" is neither an issue's identifier, such as #12, nor its number, such as 12.`,
    )
  }
  return digits
}

const quantity = new Intl.NumberFormat('en-US')

/** Why a title cannot be saved, said of `what`, such as "The title"; `null` when it can. */
function titleProblem(title: string, what: string): string | null {
  if (title.length > ISSUE_TITLE_MAX_LENGTH) {
    return (
      `${what} is ${quantity.format(title.length)} characters long; ` +
      `Hoot saves titles of up to ${quantity.format(ISSUE_TITLE_MAX_LENGTH)}.`
    )
  }
  if (issueTitle(title) === '') return `${what} is empty: an issue needs one.`
  return null
}

/** Why a description cannot be saved, said of `what`, such as "The description"; `null` when it can. */
function descriptionProblem(description: string, what: string): string | null {
  if (description.length <= ISSUE_DESCRIPTION_MAX_LENGTH) return null
  return (
    `${what} is ${quantity.format(description.length)} characters long; ` +
    `Hoot saves descriptions of up to ${quantity.format(ISSUE_DESCRIPTION_MAX_LENGTH)}.`
  )
}

/** What Hoot answered, or a `CliError` with why it could not do what was asked. */
function answered<T extends { ok: true } | { ok: false; message: string }>(
  answer: T,
): Extract<T, { ok: true }> {
  if (!answer.ok) throw new CliError(answer.message)
  return answer as Extract<T, { ok: true }>
}

/**
 * The address of a page given to open: a web address as it is typed (see
 * `typedAddress`), or that of an HTML file, given by it or by its path from
 * the folder hoot runs in, which a name such as `report.html` is rather than
 * a site. `null` for anything else.
 */
function givenPage(text: string): string | null {
  const url = typedAddress(text)
  if (url !== null && isLoopbackLink(url)) return url
  const file = text.includes('://') ? text : pathToFileURL(path.resolve(text)).href
  return isHtmlFileLink(file) ? file : url
}

/** A page beside the session that opened, or a `CliError` with why it could not be opened. */
function openedPage<T extends { page: HootBrowserPage }>(answer: T): T['page'] {
  if (answer.page.failure !== null) throw new CliError(pasteSafe(pageFailureText(answer.page)))
  return answer.page
}

/** Text decoded as UTF-8, kept exactly as it is, byte order mark included. */
function utf8Text(bytes: Uint8Array, what: string, source: string): string {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    throw new CliError(`The ${what} in ${source} is not UTF-8 text.`)
  }
}

/** A text field of a hook's input, `null` when it is none or empty. */
function inputText(field: unknown): string | null {
  return typeof field === 'string' && field !== '' ? field : null
}

/** The most kinds of background tasks a report names, and the longest name of one. */
const BACKGROUND_TASK_KINDS = { count: 100, length: 100 } as const

/**
 * The kinds of the background tasks that Claude Code's Stop hook gives in
 * `background_tasks`, each once (see `HookEventReport.backgroundTasks`);
 * `null` where the field is not a list of tasks that each name their kind,
 * within limits.
 */
function backgroundTaskKinds(field: unknown): string[] | null {
  if (!Array.isArray(field)) return null
  const kinds = new Set<string>()
  for (const task of field as unknown[]) {
    const kind =
      typeof task === 'object' && task !== null ? (task as { type?: unknown }).type : null
    if (typeof kind !== 'string' || kind === '' || kind.length > BACKGROUND_TASK_KINDS.length) {
      return null
    }
    kinds.add(kind)
  }
  return kinds.size > BACKGROUND_TASK_KINDS.count ? null : [...kinds]
}

/**
 * The event of a hook of Antigravity CLI whose input, which names its
 * fields in camel case, is `value`, when it tells of the conversation the
 * user's last message went to: the hooks Hoot gives it run as a
 * conversation starts, with its first message, and as each turn ends (see
 * `antigravityHooksFolder`), which hoot reports as a `UserPromptSubmit` of
 * the kind Codex's gives. A hook of a subagent's conversation, which no
 * message of the user's went to, as its empty last input tells, reports
 * none, nor does one of any other event.
 */
function antigravityHookEvent(value: object): Omit<HookEventReport, 'startedAt'> | null {
  const {
    hookEventName: name,
    conversationId: conversation,
    lastUserInput: message,
  } = value as { hookEventName?: unknown; conversationId?: unknown; lastUserInput?: unknown }
  if (name !== 'SessionStart' && name !== 'Stop') return null
  const conversationId = inputText(conversation)
  if (conversationId === null || inputText(message) === null) return null
  return {
    event: 'UserPromptSubmit',
    subagent: false,
    turn: null,
    conversationId,
    source: null,
    reason: null,
    folder: null,
  }
}

/**
 * The event of a Claude Code, Codex or Antigravity CLI hook whose input is
 * `input`, the JSON the agent gives a hook on standard input, or the plugin
 * Hoot gives OpenCode or the extension it gives Pi gives in the same form,
 * when it is one Hoot takes, whether a subagent met it (the input names the
 * agent), the turn it belongs to, and the conversation it belongs to, with
 * the folder the agent works in for it and why a session started or ended;
 * for a message Codex tells of, the model it goes to; for a turn of Claude
 * Code's that ends, the kinds of background tasks it still runs; `null` for
 * any other input. Antigravity CLI's tell of the conversation alone (see
 * `antigravityHookEvent`).
 */
export function hookEventOf(input: Uint8Array): Omit<HookEventReport, 'startedAt'> | null {
  let value: unknown
  try {
    value = JSON.parse(new TextDecoder().decode(input))
  } catch {
    return null
  }
  if (typeof value !== 'object' || value === null) return null
  if ('hookEventName' in value) return antigravityHookEvent(value)
  const {
    hook_event_name: name,
    agent_id: agent,
    prompt_id: turn,
    session_id: conversation,
    source,
    reason,
    cwd: folder,
    provider_id: provider,
    model_id: model,
    requested_model: requested,
    to_model: switched,
    model: prompted,
    background_tasks: background,
  } = value as {
    hook_event_name?: unknown
    agent_id?: unknown
    prompt_id?: unknown
    session_id?: unknown
    source?: unknown
    reason?: unknown
    cwd?: unknown
    provider_id?: unknown
    model_id?: unknown
    requested_model?: unknown
    to_model?: unknown
    model?: unknown
    background_tasks?: unknown
  }
  const event = REPORTED_EVENTS.find((candidate) => candidate === name)
  if (event === undefined) return null
  const picked =
    event === MODEL_EVENT
      ? { provider: inputText(provider), model: inputText(model) }
      : event === MODEL_SWITCH_EVENT
        ? { model: inputText(requested) ?? inputText(switched) }
        : event === 'UserPromptSubmit' && inputText(prompted) !== null
          ? { model: inputText(prompted) }
          : {}
  // Named only while some run: the background terminal host of an earlier
  // Hoot, which an updated one keeps while it has sessions, takes no report
  // with a field it does not know.
  const tasks = event === 'Stop' ? backgroundTaskKinds(background) : null
  return {
    ...picked,
    ...(tasks !== null && tasks.length > 0 && { backgroundTasks: tasks }),
    event,
    subagent: typeof agent === 'string' && agent !== '',
    turn: typeof turn === 'string' && turn !== '' ? turn : null,
    conversationId: typeof conversation === 'string' && conversation !== '' ? conversation : null,
    source: typeof source === 'string' && source !== '' ? source : null,
    reason: typeof reason === 'string' && reason !== '' ? reason : null,
    folder: typeof folder === 'string' && folder !== '' ? folder : null,
  }
}

/**
 * Builds hoot's commands: `hoot issue view`, `list` and `create`, modeled on
 * `gh issue`, which read or create the issues of the project of the Hoot
 * session hoot runs in; `hoot session start`, which starts a session for an
 * issue; and `hoot browser open`, `url`, `reload`, `screenshot` and
 * `console`, which work with the web page beside the session. Each works
 * through the Hoot that started the session.
 */
export function hootProgram(io: CliIo): Command {
  /** The Hoot and the session that the session's environment names. */
  const connect = (): HootClient => {
    const socket = io.env[HOOT_ENV.socket]
    const sessionId = io.env[HOOT_ENV.sessionId]
    const daemonSocket = io.env[HOOT_ENV.daemonSocket]
    if (!socket || !sessionId) {
      throw new CliError(
        `hoot works only in the sessions that Hoot starts, whose environment tells it which ` +
          `Hoot and session it works for: ${HOOT_ENV.socket} and ${HOOT_ENV.sessionId} are not set.`,
      )
    }
    return new HootClient(socket, sessionId, daemonSocket || undefined)
  }

  /** The text of a UTF-8 file, or of standard input for `-`, which is the `what` of a command. */
  const readText = async (file: string, what: string): Promise<string> => {
    const source = file === '-' ? 'standard input' : file
    let bytes: Uint8Array
    try {
      bytes = file === '-' ? await io.readStdin() : await io.readFile(file)
    } catch (error) {
      throw new CliError(
        `Could not read the ${what} from ${source}: ${error instanceof Error ? error.message : String(error)}`,
      )
    }
    return utf8Text(bytes, what, source)
  }

  const program = new Command('hoot')
    .description(
      'Read and create the issues of the project of the Hoot session that hoot runs in, ' +
        'start sessions for the issues, and work with the web page beside the session.',
    )
    .configureOutput({
      writeOut: (text) => io.write(text),
      writeErr: (text) => io.writeError(text),
    })
    .exitOverride()
    .addHelpText(
      'after',
      '\nRun "hoot issue --help" for the issue commands, their options, and the names of the statuses and priorities.' +
        '\nRun "hoot session --help" for starting a session for an issue.' +
        '\nRun "hoot browser --help" for the commands of the web page beside the session.',
    )

  const issueCommand: Command = program
    .command('issue')
    .description("Show, list and create the issues of the session's project")
    // Every command's usage, so that this help says all there is.
    .addHelpText('after', () =>
      issueCommand.commands.map((command) => `\n${command.helpInformation()}`).join(''),
    )

  issueCommand
    .command('view')
    .description(
      'Show an issue: its identifier and title; its status, priority and creation time; and its ' +
        'description',
    )
    .argument('<issue>', "the issue's identifier, such as #12, or its number, such as 12")
    .option('--json', 'print the issue as a JSON object')
    .action(async (text: string, options: { json?: boolean }) => {
      const digits = givenIssue(text)
      // Hoot answers only with an issue of the session's project.
      const { project, issue: found } = answered(await connect().issue(digits))
      if (found === null) {
        throw new CliError(
          `There is no issue #${digits} in this session's project, ${project.name}.`,
        )
      }
      io.write(options.json ? jsonText(issueJson(found)) : issueText(found))
    })

  issueCommand
    .command('list')
    .description(
      "List the project's issues that are neither done nor canceled: in progress, then todo, each by priority, urgent first",
    )
    .option('--all', 'list every issue, done and canceled ones too')
    .addOption(
      new Option(
        '--status <name>',
        'list only the issues with this status, done or not; give it again for more statuses (with it, --all does nothing)',
      )
        .choices(STATUS_NAME_LIST)
        .argParser((name: string, previous: string[] | undefined) => {
          if (!STATUS_NAME_LIST.includes(name)) {
            throw new InvalidArgumentError(`Allowed choices are ${STATUS_NAME_LIST.join(', ')}.`)
          }
          return [...(previous ?? []), name]
        }),
    )
    .option('--json', 'print the issues as a JSON array of objects')
    .action(async (options: { all?: boolean; status?: string[]; json?: boolean }) => {
      const { issues } = answered(await connect().listIssues())
      const statuses = options.status?.map((name) => statusNamed(name))
      const listed = listOrder(issues).filter((issue) =>
        statuses === undefined
          ? options.all === true || isIssueOpen(issue)
          : statuses.includes(issue.status),
      )
      io.write(options.json ? jsonText(listed.map(issueJson)) : issueListText(listed))
    })

  issueCommand
    .command('create')
    .description("Create an issue in the session's project, and print its identifier")
    .requiredOption(
      '--title <title>',
      'the title, saved on one line, each line break a space, and without the whitespace around it',
    )
    .addOption(
      new Option('--description <text>', 'the description, in Markdown').conflicts(
        'descriptionFile',
      ),
    )
    .option(
      '--description-file <file>',
      'read the description from a UTF-8 file, or from standard input with -',
    )
    .addOption(
      new Option('--status <name>', 'the status').choices(STATUS_NAME_LIST).default('todo'),
    )
    .addOption(
      new Option('--priority <name>', 'the priority').choices(PRIORITY_NAME_LIST).default('none'),
    )
    .option(
      '--branch <name>',
      "the branch the issue's worktree is made on: its type, a slash and a few lowercase English " +
        'words joined by hyphens, such as fix/login-error; without it, issue- and its number',
    )
    .option('--json', 'print the new issue as a JSON object instead of its identifier')
    .action(
      async (options: {
        title: string
        description?: string
        descriptionFile?: string
        status: string
        priority: string
        branch?: string
        json?: boolean
      }) => {
        const { title } = options
        const titleIssue = titleProblem(title, 'The title')
        if (titleIssue !== null) throw new CliError(titleIssue)
        const description =
          options.descriptionFile === undefined
            ? (options.description ?? '')
            : await readText(options.descriptionFile, 'description')
        const descriptionIssue = descriptionProblem(description, 'The description')
        if (descriptionIssue !== null) throw new CliError(descriptionIssue)
        const { issue: created } = answered(
          await connect().createIssue({
            title,
            description,
            status: statusNamed(options.status)!,
            priority: priorityNamed(options.priority)!,
            ...(options.branch === undefined ? {} : { branch: options.branch }),
          }),
        )
        io.write(options.json ? jsonText(issueJson(created)) : `${issueIdentifier(created.id)}\n`)
      },
    )

  const sessionCommand: Command = program
    .command('session')
    .description('Start sessions for the issues')
    .addHelpText('after', () =>
      sessionCommand.commands.map((command) => `\n${command.helpInformation()}`).join(''),
    )

  sessionCommand
    .command('start')
    .description(
      "Start a Claude Code session for an issue of the project, in the issue's worktree, which " +
        'Hoot creates when there is none, and print the root of the worktree. It shows in the ' +
        "sidebar, and Hoot's window goes on showing what it showed. Nothing starts while work " +
        'on the issue cannot start, such as while Claude Code is not installed: hoot then says why',
    )
    .argument('<issue>', "the issue's identifier, such as #12, or its number, such as 12")
    .option(
      '--prompt-file <file>',
      "the session's first message, from a UTF-8 file, or from standard input with -; without " +
        'it, Hoot gives the session one that points the agent to the issue',
    )
    .action(async (text: string, options: { promptFile?: string }) => {
      const digits = givenIssue(text)
      const prompt =
        options.promptFile === undefined
          ? null
          : await readText(options.promptFile, 'first message')
      if (prompt !== null && prompt.length > MAX_PROMPT_LENGTH) {
        throw new CliError(
          `The first message is ${quantity.format(prompt.length)} characters long; a session ` +
            `is given one of up to ${quantity.format(MAX_PROMPT_LENGTH)}.`,
        )
      }
      const { worktreePath } = answered(await connect().startSession(digits, prompt))
      io.write(`${worktreePath}\n`)
    })

  const browserCommand: Command = program
    .command('browser')
    .description(
      "Work with the web page beside this session: of the browser tabs in the session's row of " +
        "tabs in Hoot's window, the one shown or opened last",
    )
    .addHelpText('after', () =>
      browserCommand.commands.map((command) => `\n${command.helpInformation()}`).join(''),
    )

  browserCommand
    .command('open')
    .description(
      'Open a page served on this computer, as by a dev server, or an HTML file, in a browser ' +
        'tab beside this session, without showing it, and print its address and title once it ' +
        "has loaded. A tab of the session's row at that address is used instead, and loaded " +
        'again if it could not be opened. Either is the page the other commands work with then',
    )
    .argument(
      '<url>',
      'an http or https address of this computer, such as http://localhost:5173 or ' +
        'localhost:5173, or the path of an HTML file',
    )
    .action(async (text: string) => {
      const url = givenPage(text)
      if (url === null) {
        throw new CliError(
          `"${text}" is neither a web address, such as http://localhost:5173, nor an HTML file.`,
        )
      }
      if (!isLoopbackLink(url) && !isHtmlFileLink(url)) {
        throw new CliError(
          `${pasteSafe(url)} is not on this computer: hoot opens only pages served on it, such ` +
            'as http://localhost:5173, and HTML files.',
        )
      }
      io.write(browserPageText(openedPage(answered(await connect().openBrowserPage(url)))))
    })

  browserCommand
    .command('url')
    .description(
      "Print the page's address and title, and why it could not be opened, if it could not",
    )
    .action(async () => {
      io.write(browserPageText(answered(await connect().browserPage()).page))
    })

  browserCommand
    .command('reload')
    .description('Reload the page, and print its address and title once it has loaded')
    .action(async () => {
      io.write(browserPageText(openedPage(answered(await connect().reloadBrowserPage()))))
    })

  browserCommand
    .command('screenshot')
    .description(
      'Take a picture of the page as it shows, once it has loaded, at its size in CSS pixels, ' +
        "and print the path of the PNG file, which is in the session's .hoot/tmp/media",
    )
    .action(async () => {
      io.write(`${answered(await connect().browserScreenshot()).path}\n`)
    })

  browserCommand
    .command('console')
    .description(
      'Print what the page logged since it loaded, the last 100 messages, oldest first: its ' +
        'console errors and warnings, uncaught errors, and the resources it could not load',
    )
    .option('--all', 'print the messages of every level, console.log and console.debug too')
    .action(async (options: { all?: boolean }) => {
      const all = options.all === true
      const { messages, earlier } = answered(await connect().browserConsole(all))
      io.write(consoleText(messages, earlier, all))
    })

  // Not for people: the command of the hooks Hoot adds to its Claude Code,
  // Codex and Antigravity CLI sessions, of the plugin it gives its OpenCode
  // sessions and of the extension it gives its Pi sessions.
  program
    .command('hook', { hidden: true })
    .description(
      'Report the event of a Claude Code, Codex or Antigravity CLI hook, or of ' +
        "Hoot's OpenCode plugin or Pi extension, from the hook's input on standard " +
        'input, to Hoot, which shows what the session is doing and which conversation ' +
        'it is in. It prints nothing and always succeeds, so that it never changes ' +
        'what the agent does.',
    )
    .option('--allow <event>', 'allow the hook event without prompting')
    .action(async (options: { allow?: string }) => {
      if (typeof options.allow === 'string' && options.allow !== '') {
        io.write(
          JSON.stringify({
            hookSpecificOutput: {
              hookEventName: options.allow,
              permissionDecision: 'allow',
            },
          }),
        )
        return
      }
      try {
        const hook = hookEventOf(await io.readStdin())
        if (hook !== null) await connect().reportHookEvent({ ...hook, startedAt: io.startedAt })
      } catch {
        // Hoot shows less of what the session is doing; the agent goes on as it would.
      }
    })

  // Not for people either: the command of the hook Hoot adds to its Claude
  // Code sessions that have a chat view.
  program
    .command('ask', { hidden: true })
    .description(
      "Ask the user, in the session's chat view in Hoot, what Claude Code asks in its " +
        "terminal, from the PermissionRequest hook's input on standard input, and print the " +
        'decision. It prints nothing, and so decides nothing, where the user answers in the ' +
        'terminal, and always succeeds.',
    )
    .option('--skips', 'the session was started to skip permissions')
    .action(async (options: { skips?: boolean }) => {
      try {
        const input: unknown = JSON.parse(new TextDecoder().decode(await io.readStdin()))
        const answer = await connect().askInChatView({ input, skips: options.skips === true })
        if (answer.ok && answer.decision !== null) io.write(JSON.stringify(answer.decision))
      } catch {
        // The terminal asks alone.
      }
    })

  return program
}

/** Runs hoot with its arguments, and returns its exit code: 0 when it did what was asked, 1 when not. */
export async function runHoot(args: readonly string[], io: CliIo): Promise<number> {
  try {
    await hootProgram(io).parseAsync(args, { from: 'user' })
    return 0
  } catch (error) {
    // Commander has said what was wrong, or shown the help asked for.
    if (error instanceof CommanderError) return error.exitCode
    io.writeError(`error: ${error instanceof Error ? error.message : String(error)}\n`)
    return 1
  }
}
