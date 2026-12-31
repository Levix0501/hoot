/**
 * Codex's conversation as a chat view shows it: the rows Hoot makes of the
 * items its app server tells of, what those rows and what Codex asks are to
 * the reader, and what Codex takes for an answer.
 */
import type {
  AlwaysAllowed,
  AskCard,
  ChatViewAnswer,
  ChatViewAsk,
  ChatViewItem,
  ChatViewNotice,
  ChatViewRow,
  ChatViewToolUse,
  ToolCall,
  ToolPart,
} from './chat-view'
import { withPictures } from './chat-view-pictures'
import {
  callOfChanges,
  changeCall,
  changesIn,
  colored,
  commandParts,
  type Fields,
  fieldsOf,
  type FileChange,
  firstLine,
  inputPart,
  itemsOf,
  lineCount,
  listOf,
  MAX_CHANGE,
  outputParts,
  perFile,
  pictured,
  printed,
  shortened,
  subjectOf,
  textOf,
  todoList,
  todoOf,
} from './conversation-parts'

/** The words of a command line, as a POSIX shell reads them. */
function shellWords(line: string): string[] {
  const words: string[] = []
  let word: string | null = null
  for (let at = 0; at < line.length; at += 1) {
    const char = line[at]!
    if (/\s/.test(char)) {
      if (word !== null) words.push(word)
      word = null
      continue
    }
    word ??= ''
    if (char === "'") {
      const end = line.indexOf("'", at + 1)
      const quoted = line.slice(at + 1, end === -1 ? line.length : end)
      word += quoted
      at += quoted.length + 1
    } else if (char === '"') {
      for (at += 1; at < line.length && line[at] !== '"'; at += 1) {
        if (line[at] === '\\' && '"\\$`'.includes(line[at + 1] ?? ' ')) at += 1
        word += line[at]!
      }
    } else if (char === '\\') {
      at += 1
      word += line[at] ?? ''
    } else word += char
  }
  if (word !== null) words.push(word)
  return words
}

/** What a command runs: Codex runs each in a shell, `/bin/zsh -lc 'npm test'`, which goes without saying. */
export function codexScript(command: string): string {
  if (!/^\S*sh\s+-l?c\s/.test(command)) return command
  const words = shellWords(command)
  return words.length === 3 ? words[2]! : command
}

/** What the user answers a question that Codex asked while it went on with (see `codexAnswers`). */
const ANSWERS = 'send_user_message_question_reply'

/** The row of a message of the user's; `rewinds` is whether Codex can go back to before it. */
function messageRow(id: string, item: Fields, rewinds: boolean): ChatViewRow {
  const content = listOf(item.content)
  const said = content
    .filter(({ type }) => type === 'text')
    .map((part) => textOf(part.text))
    .join('\n')
    .trim()
  const [, answers] = new RegExp(`^<${ANSWERS}>([\\s\\S]*)</${ANSWERS}>$`).exec(said) ?? []
  const pictures = content
    .filter(({ type }) => type === 'localImage')
    .map(({ path }) => textOf(path))
  return {
    id,
    role: 'user',
    text: withPictures(answers === undefined ? said : answersIn(answers), pictures),
    ...(typeof item.startedAtMs === 'number' && { at: item.startedAtMs }),
    // Answers say nothing without their questions, so that they are not to be written anew.
    ...(rewinds && answers === undefined && { rewinds }),
  }
}

/** The answers in a reply to questions, each under its question, which shows nowhere else. */
function answersIn(reply: string): string {
  try {
    return listOf(JSON.parse(reply))
      .map(({ question, answer }) => [question, answer].map(textOf).filter(Boolean).join('\n'))
      .join('\n\n')
  } catch {
    return reply.trim()
  }
}

/** What of an item is told: that it started, that it is done, or all there is of it, as of one of a conversation opened later. */
export type CodexItemTold = 'started' | 'done' | 'whole'

/** The items whose text Codex streams. */
export function isCodexText(type: unknown): boolean {
  return type === 'agentMessage' || type === 'plan' || type === 'reasoning'
}

/**
 * What Codex tells of what it thought, in the parts it tells that in, each
 * with a title of its own: a summary of it, or where there is none, the
 * thoughts themselves, which only few models give.
 */
export function codexThoughts({ summary, content }: Fields): string[] {
  const parts = [summary, content].find((each) => Array.isArray(each) && each.length > 0)
  return Array.isArray(parts) ? parts.map(textOf) : []
}

/** The row of a part of what Codex thought, by the row of the item that is. */
export function codexThoughtRow(item: string, part: number): string {
  return `${item}/${part}`
}

/** What the terminal has Codex told once the user approved its plan, and Hoot does. */
export const CODEX_IMPLEMENTS = 'Implement the plan.'

/** What a chat view is told of a plan, by the id of its row, as a call that has it, also while it is being written. */
export function codexPlan(id: string, plan: string): ChatViewToolUse {
  return { id, name: 'plan', input: { plan } }
}

/** The row of a plan. */
export function codexPlanRow(id: string, plan: string): ChatViewRow {
  return { id, role: 'assistant', text: '', uses: [codexPlan(id, plan)] }
}

/** The plans in `rows` that the user approved, by their calls, each with the row that has Codex go by it: the next thing it was told. */
function approvedPlans(rows: readonly ChatViewRow[]): ReadonlyMap<string, string> {
  const approved = new Map<string, string>()
  let last: string | null = null
  for (const { id, role, text, uses = [] } of rows) {
    last = uses.findLast(({ name }) => name === 'plan')?.id ?? last
    if (role !== 'user') continue
    if (last !== null && text === CODEX_IMPLEMENTS) approved.set(last, id)
    last = null
  }
  return approved
}

/** What a chat view is told of a call of a tool's; `null` for an item that is none. */
function callOf(item: Fields): Fields | null {
  switch (item.type) {
    case 'commandExecution':
      return {
        script: codexScript(textOf(item.command)),
        actions: listOf(item.commandActions).map(({ type, name, path, query }) => ({
          type,
          name,
          path,
          query,
        })),
        status: item.status,
        output: shortened(colored(textOf(item.aggregatedOutput)).trimEnd()),
        exit: item.exitCode,
      }
    case 'fileChange':
      return { status: item.status, changes: changesOf(item.changes) }
    case 'mcpToolCall':
      return {
        server: item.server,
        tool: item.tool,
        arguments: item.arguments,
        status: item.status,
        output: shortened(
          textOf(fieldsOf(item.error).message) || printed(fieldsOf(item.result).content),
        ),
      }
    case 'dynamicToolCall':
      return {
        tool: item.tool,
        arguments: item.arguments,
        status: item.success === false ? 'failed' : item.status,
        output: shortened(printed(item.contentItems)),
      }
    case 'webSearch': {
      const { query, queries, url } = fieldsOf(item.action)
      const searched = Array.isArray(queries) ? queries.map(textOf).join(', ') : ''
      return { query: textOf(url) || textOf(query) || searched || item.query }
    }
    case 'imageView':
      return { path: item.path }
    case 'imageGeneration':
      return { prompt: item.revisedPrompt, path: item.savedPath, status: item.status }
    case 'collabAgentToolCall':
      return { tool: item.tool, prompt: item.prompt, status: item.status }
    case 'subAgentActivity':
      return { kind: item.kind, agent: item.agentThreadId, path: item.agentPath }
    case 'sleep':
      return { seconds: Number(item.durationMs) / 1_000 }
    case 'todoList':
      return { steps: item.steps }
    default:
      return null
  }
}

/**
 * When a call began and was done; a command by how long it ran, not how long
 * it waited to be allowed. What nothing tells that apart of has no times: a
 * change of files, which takes no time by itself, and what the user turned down.
 */
function timesOf(item: Fields): Partial<ChatViewToolUse> {
  const { type, status, startedAtMs, completedAtMs, durationMs } = item
  if (typeof startedAtMs !== 'number') return {}
  if (type === 'fileChange' || status === 'declined') return {}
  if (typeof completedAtMs !== 'number') return { began: startedAtMs }
  const began = typeof durationMs === 'number' ? completedAtMs - durationMs : startedAtMs
  return { began, ended: completedAtMs }
}

/** A picture an item has: in a `data:` address, or in a file, as that was at a moment, in milliseconds since the Unix epoch. */
export type CodexPicture = { uri: string } | { path: string; at: number }

/** The pictures an item gave back, once it is done. */
export function codexPictures(item: Fields): CodexPicture[] {
  switch (item.type) {
    case 'mcpToolCall':
      return listOf(fieldsOf(item.result).content)
        .filter(({ type }) => type === 'image')
        .map(({ mimeType, data }) => ({ uri: `data:${textOf(mimeType)};base64,${textOf(data)}` }))
    case 'dynamicToolCall':
      return listOf(item.contentItems)
        .filter(({ type }) => type === 'inputImage')
        .map(({ imageUrl }) => ({ uri: textOf(imageUrl) }))
    case 'imageView':
      return pictureFile(item.path, item.completedAtMs)
    case 'imageGeneration': {
      const data = textOf(item.result)
      return data === ''
        ? pictureFile(item.savedPath, item.completedAtMs)
        : [{ uri: `data:image/png;base64,${data}` }]
    }
    default:
      return []
  }
}

function pictureFile(path: unknown, at: unknown): CodexPicture[] {
  return textOf(path) === '' || typeof at !== 'number' ? [] : [{ path: textOf(path), at }]
}

/** What a change does to each file. */
function changesOf(changes: unknown): FileChange[] {
  return listOf(changes).map((change) => {
    const kind = fieldsOf(change.kind)
    const type = kind.type === 'add' || kind.type === 'delete' ? kind.type : 'update'
    // Where the file went is told after its lines.
    const diff = textOf(change.diff).replace(/\n\nMoved to: [^\n]*$/, '')
    const lines = diff.split('\n')
    const count = (sign: string) => lines.filter((line) => line.startsWith(sign)).length
    return {
      path: textOf(change.path),
      movedTo: textOf(kind.move_path),
      type,
      added: type === 'add' ? lineCount(diff) : type === 'delete' ? 0 : count('+'),
      removed: type === 'delete' ? lineCount(diff) : type === 'add' ? 0 : count('-'),
      diff: diff.length > MAX_CHANGE ? '' : diff,
    }
  })
}

/**
 * The rows an item of a turn's makes, by the id that `turn` gives them in the
 * conversation (see `codexTurnOf`); none for one that shows nothing. Codex
 * goes back by whole turns, to before a message that `rewinds`: one that a
 * turn began with.
 */
export function codexRows(
  turn: string,
  value: unknown,
  told: CodexItemTold,
  rewinds = false,
): ChatViewRow[] {
  const item = fieldsOf(value)
  const id = `${turn}/${textOf(item.id)}`
  const done = told !== 'started'
  switch (item.type) {
    case 'userMessage':
      return done ? [messageRow(id, item, rewinds)] : []
    case 'agentMessage':
      return done ? [{ id, role: 'assistant', text: textOf(item.text) }] : []
    case 'plan':
      return done ? [codexPlanRow(id, textOf(item.text))] : []
    case 'reasoning':
      if (!done) return []
      return codexThoughts(item).map((text, part) => ({
        id: codexThoughtRow(id, part),
        role: 'thought',
        text,
        // The first took as long as all of them.
        ...(part === 0 && timesOf(item)),
      }))
    case 'contextCompaction':
      return done ? [{ id, role: 'compacted', text: '' }] : []
    case 'enteredReviewMode': {
      const text = `Code review started: ${textOf(item.review)}`
      return done ? [{ id, role: 'notice', text }] : []
    }
    case 'commandExecution': {
      if (item.source !== 'userShell') break
      const command = `! ${codexScript(textOf(item.command))}`
      const output = shortened(textOf(item.aggregatedOutput))
      const rows: ChatViewRow[] = []
      if (told !== 'done') rows.push({ id, role: 'user', text: command })
      if (done && output.trim() !== '')
        rows.push({ id: `${id}/output`, role: 'output', text: output })
      return rows
    }
  }
  const call = callOf(item)
  if (call === null) return []
  const input = { ...call, ...pictured(codexPictures(item).length) }
  const use = { id, name: textOf(item.type), input, ...timesOf(item) }
  return [{ id: told === 'done' ? `${id}/done` : id, role: 'assistant', text: '', uses: [use] }]
}

/** The turn a row is of. */
export function codexTurnOf(row: string): string {
  return row.split('/', 1)[0]!
}

/** The rows of turns that are over, the first first; `rewinds` is whether Codex can go back in them. */
export function codexConversationRows(turns: readonly Fields[], rewinds = false): ChatViewRow[] {
  return turns.flatMap((turn, index) => {
    const [first, ...others] = listOf(turn.items)
    // A review is two turns: one that is what its reviewer is asked and never ends, and its own.
    const [next] = listOf(turns[index + 1]?.items)
    const asksReviewer = first?.type === 'userMessage' && others.length === 0
    return asksReviewer && next?.type === 'enteredReviewMode' ? [] : turnRows(turn, rewinds)
  })
}

/** The rows of a whole turn, in the order things began in it. */
function turnRows({ id, items, status, error }: Fields, rewinds: boolean): ChatViewRow[] {
  const turn = textOf(id)
  const message = listOf(items).find(({ type }) => type === 'userMessage')
  let last = 0
  const began = listOf(items).map((item) => {
    last = typeof item.startedAtMs === 'number' ? item.startedAtMs : last
    return { item, at: last }
  })
  return [
    ...began
      .toSorted((a, b) => a.at - b.at)
      .flatMap(({ item }) => codexRows(turn, item, 'whole', rewinds && item === message)),
    ...codexEndRows(turn, status, error),
  ]
}

/** The rows that tell how a turn ended, where it did not just come to its end. */
export function codexEndRows(turn: string, status: unknown, error: unknown): ChatViewRow[] {
  const id = `${turn}/end`
  if (status === 'interrupted') return [{ id, role: 'stopped', text: '' }]
  const message = textOf(fieldsOf(error).message)
  if (status !== 'failed' || message === '') return []
  return [{ id, role: 'notice', level: 'error', text: message }]
}

/** What Codex warns of: its first line, and what it says besides. */
export function codexWarning(message: unknown, details?: unknown): ChatViewNotice {
  const all = [message, details].map((part) => textOf(part).trim()).filter(Boolean)
  const [text = '', ...lines] = all.join('\n').split('\n')
  // Not set in, as under a line of its own in the terminal.
  const by = Math.min(
    ...lines.filter((line) => line.trim() !== '').map((line) => line.search(/\S/)),
  )
  return { level: 'warning', text, detail: lines.map((line) => `\n${line.slice(by)}`).join('') }
}

/** What the terminal says of a hook that failed, or that kept something from happening. */
const HOOK_ENDS: Record<string, string> = {
  failed: 'Hook failed',
  blocked: 'Blocked by hook',
  stopped: 'Hook stopped',
}

/** What went wrong with a hook that ran; `null` for one that went well. */
export function codexHookNotice(run: unknown): ChatViewNotice | null {
  const { status, entries } = fieldsOf(run)
  const end = HOOK_ENDS[textOf(status)]
  if (end === undefined) return null
  // What it gives the agent to know is not for the user.
  const said = listOf(entries).filter(({ kind }) => kind !== 'context')
  return { ...codexWarning(end, said.map(({ text }) => text).join('\n')), level: 'error' }
}

/**
 * The conversation of `rows`: what the user and Codex wrote, and in between
 * the tool calls Codex made one after the other. While `busy`, a call that is
 * not done runs.
 */
export function codexItems(rows: readonly ChatViewRow[], busy: boolean): ChatViewItem[] {
  const ended = new Set<unknown>()
  for (const { uses } of rows) {
    for (const { name, input } of uses ?? []) {
      if (name !== 'subAgentActivity') continue
      const { kind, agent } = fieldsOf(input)
      if (hasAgentEnded(kind)) ended.add(agent)
      else ended.delete(agent)
    }
  }
  const approved = approvedPlans(rows)
  /** What the plans say themselves: that the user approved them. */
  const approvals = new Set(approved.values())
  return itemsOf(rows, {
    message: (id, text) => (approvals.has(id) ? null : { kind: 'message', id, text }),
    calls: ({ id, name, input }) => callsOf(id, name, fieldsOf(input), busy, ended),
    plan: ({ id, name, input }) =>
      name === 'plan' ? { text: textOf(fieldsOf(input).plan), approved: approved.has(id) } : null,
  })
}

/** Whether a subagent came to its end by an activity of its of this kind. */
export function hasAgentEnded(kind: unknown): boolean {
  return kind === 'completed' || kind === 'interrupted'
}

/** How a call is doing, by Codex's word for it. */
function statusOf(status: unknown, busy: boolean): ToolCall['status'] {
  if (status === 'inProgress') return busy ? 'running' : 'done'
  return status === 'failed' || status === 'declined' ? 'failed' : 'done'
}

/** What a call shows as, if as anything. */
function callsOf(
  id: string,
  type: string,
  input: Fields,
  busy: boolean,
  ended: ReadonlySet<unknown>,
): ToolCall[] {
  const status = statusOf(input.status, busy)
  const call = (name: string, subject: string, more: Partial<ToolCall> = {}): ToolCall => ({
    id,
    name,
    subject: firstLine(subject),
    file: null,
    lines: null,
    status,
    parts: [],
    ...pictured(input.pictures),
    ...more,
  })
  switch (type) {
    case 'commandExecution': {
      const script = textOf(input.script)
      return [
        call('Shell', script, {
          ...gist(listOf(input.actions)),
          parts: commandParts(
            { command: script },
            'sh',
            input.output,
            status === 'failed',
            typeof input.exit === 'number' ? input.exit : null,
          ),
        }),
      ]
    }
    case 'fileChange':
      return callOfChanges(
        id,
        changesIn(input.changes).map((change) => changeCall(id, change, status)),
      )
    case 'mcpToolCall':
    case 'dynamicToolCall': {
      const given = fieldsOf(input.arguments)
      const [server, tool] = [textOf(input.server), textOf(input.tool)]
      return [
        call(server === '' ? tool : `${server}: ${tool}`, subjectOf(given), {
          parts: [
            ...(Object.keys(given).length === 0 ? [] : [inputPart(given)]),
            ...outputParts(input.output, status === 'failed'),
          ],
        }),
      ]
    }
    case 'webSearch':
      return [call('Web search', textOf(input.query))]
    case 'imageView':
      return [call('View image', textOf(input.path), { file: textOf(input.path) })]
    case 'imageGeneration': {
      const path = textOf(input.path)
      const parts: ToolPart[] = path === '' ? [] : [{ kind: 'output', text: path, failed: false }]
      return [call('Generate image', textOf(input.prompt), { parts })]
    }
    case 'collabAgentToolCall': {
      const prompt = textOf(input.prompt)
      const parts: ToolPart[] = prompt === '' ? [] : [{ kind: 'prose', text: prompt }]
      return [call('Agent', prompt || textOf(input.tool), { parts })]
    }
    case 'subAgentActivity':
      return input.kind === 'started' || input.kind === 'interacted'
        ? [
            call('Agent', codexAgentName(input.path) ?? '', {
              status: busy && !ended.has(input.agent) ? 'running' : 'done',
            }),
          ]
        : []
    case 'sleep':
      return [call('Wait', `${String(input.seconds)} s`)]
    case 'todoList': {
      const todos = listOf(input.steps).map((each) => todoOf(each.step, each.status))
      return [call('Plan', '', todoList(todos))]
    }
    default:
      return []
  }
}

/** What a command that only looks at files looks for, as Codex tells it; nothing for any other. */
function gist(actions: readonly Fields[]): Partial<ToolCall> {
  const [first] = actions
  if (first === undefined || actions.some(({ type }) => type !== first.type)) return {}
  const all = (key: string) =>
    [...new Set(actions.map((action) => textOf(action[key])))].filter(Boolean)
  switch (first.type) {
    case 'read': {
      const [path, ...others] = all('path')
      if (path !== undefined && others.length === 0)
        return { name: 'Read', subject: path, file: path }
      return { name: 'Read', subject: all('name').join(', ') }
    }
    case 'search': {
      const sought = all('query').join(', ')
      return sought === '' ? {} : { name: 'Search', subject: firstLine(sought) }
    }
    case 'listFiles':
      return { name: 'List', subject: all('path').join(', ') }
    default:
      return {}
  }
}

/** A subagent's name: the last of the path that says whose it is, as `helper` of `/root/helper`; `null` for none. */
export function codexAgentName(path: unknown): string | null {
  return textOf(path).split('/').at(-1) || null
}

/** A request of Codex's app server that waits for the user, by what it is about. */
const ASKS: Readonly<Record<string, string | undefined>> = {
  'item/commandExecution/requestApproval': 'commandExecution',
  'item/fileChange/requestApproval': 'fileChange',
  'item/tool/requestUserInput': 'questions',
  'mcpServer/elicitation/request': 'mcpToolCall',
}

/** Whether a request of Codex's app server waits for the user, whom its terminal asks too. */
export function asksUser(method: string): boolean {
  return ASKS[method] !== undefined || method === 'item/permissions/requestApproval'
}

/**
 * What a request of Codex's app server asks, for a chat view to answer;
 * `null` for one that is left to the terminal, such as a form of an MCP
 * server's, or a question for something secret. `changes` are those of the
 * files it is about, where it is about some, and `folder` is the
 * conversation's.
 */
export function codexAsk(
  method: string,
  value: unknown,
  { changes, folder }: { changes: unknown; folder: string },
): Omit<ChatViewAsk, 'id' | 'agent'> | null {
  const params = fieldsOf(value)
  const tool = ASKS[method]
  switch (tool) {
    case 'commandExecution': {
      const cwd = textOf(params.cwd)
      const input = {
        script: codexScript(textOf(params.command)),
        reason: textOf(params.reason),
        host: textOf(fieldsOf(params.networkApprovalContext).host),
        // What it is allowed besides the command, if that is not all.
        more: {
          ...(cwd !== '' && cwd !== folder && { cwd }),
          ...(params.additionalPermissions != null && {
            permissions: params.additionalPermissions,
          }),
        },
      }
      const decisions = Array.isArray(params.availableDecisions) ? params.availableDecisions : []
      const lasting = decisions.find((decision) => lastingOf(decision, input) !== null)
      return { tool, input, suggestions: lasting === undefined ? [] : [lasting] }
    }
    case 'fileChange': {
      const changed = changesOf(changes)
      // Not one that cannot say what it is about.
      if (changed.length === 0) return null
      const root = textOf(params.grantRoot)
      return {
        tool,
        input: { changes: changed, reason: textOf(params.reason), root },
        suggestions: ['acceptForSession'],
      }
    }
    case 'mcpToolCall': {
      const { _meta: meta } = params
      const about = fieldsOf(meta)
      if (about.codex_approval_kind !== 'mcp_tool_call') return null
      const lasts = Array.isArray(about.persist) && about.persist.includes('session')
      return {
        tool,
        input: {
          server: params.serverName,
          tool: about.tool_name,
          arguments: about.tool_params,
        },
        suggestions: lasts ? ['session'] : [],
      }
    }
    case 'questions': {
      const questions = listOf(params.questions)
      if (questions.length === 0 || questions.some(({ isSecret }) => isSecret === true)) return null
      return { tool, input: { questions }, suggestions: [] }
    }
    default:
      return null
  }
}

/** What a decision on a command allows from now on; `null` for one that allows nothing more, or what Hoot cannot tell. */
function lastingOf(decision: unknown, { script, host }: Fields): AlwaysAllowed | null {
  if (decision === 'acceptForSession') {
    const these = [textOf(host) || textOf(script)]
    return these[0] === '' ? null : { kind: 'these', these, session: true }
  }
  const { acceptWithExecpolicyAmendment, applyNetworkPolicyAmendment } = fieldsOf(decision)
  const words = fieldsOf(acceptWithExecpolicyAmendment).execpolicy_amendment
  if (Array.isArray(words) && words.length > 0) {
    // Every command that starts so.
    const start = words.map(textOf).join(' ')
    return start.includes('\n') ? null : { kind: 'these', these: [`${start} *`], session: false }
  }
  const rule = fieldsOf(fieldsOf(applyNetworkPolicyAmendment).network_policy_amendment)
  return rule.action === 'allow'
    ? { kind: 'these', these: [textOf(rule.host)], session: false }
    : null
}

/** What Codex asks, as the chat view shows it. */
export function codexAskCard({ id, tool, input, suggestions }: ChatViewAsk): AskCard {
  const [lasting] = suggestions
  const reason = textOf(input.reason)
  switch (tool) {
    case 'plan':
      return { kind: 'plan', plan: null, modes: [] }
    case 'questions':
      return {
        kind: 'questions',
        questions: listOf(input.questions).map((entry) => ({
          question: textOf(entry.question),
          header: textOf(entry.header),
          options: listOf(entry.options).map((option) => ({
            label: textOf(option.label),
            description: textOf(option.description),
            preview: null,
          })),
          several: false,
        })),
        // Those it asks while it goes on are answered in a message (see `codexAnswers`).
        ...(input.item !== undefined && { passes: true }),
      }
    case 'commandExecution': {
      const [script, host] = [textOf(input.script), textOf(input.host)]
      const more = fieldsOf(input.more)
      const call: ToolCall = {
        id: String(id),
        name: host === '' ? 'Shell' : 'Network',
        subject: firstLine(host || script),
        file: null,
        lines: null,
        status: 'done',
        parts: [
          ...(reason === '' ? [] : [{ kind: 'prose' as const, text: reason }]),
          ...commandParts({ command: script }, 'sh', '', false),
          ...(Object.keys(more).length === 0 ? [] : [inputPart(more)]),
        ],
      }
      const always = lasting === undefined ? null : lastingOf(lasting, input)
      return { kind: 'approval', calls: [call], always }
    }
    case 'fileChange': {
      const [first, ...others] = callsOf(String(id), tool, input, false, new Set()).flatMap(perFile)
      const root = textOf(input.root)
      const said: ToolPart[] = [
        ...(reason === '' ? [] : [{ kind: 'prose' as const, text: reason }]),
        // Codex may write anywhere in it once it is allowed.
        ...(root === '' ? [] : [inputPart({ root })]),
      ]
      const calls = [{ ...first!, parts: [...said, ...first!.parts] }, ...others]
      const files = [...new Set(changesIn(input.changes).map(({ path }) => path))]
      const always: AlwaysAllowed = { kind: 'files', files }
      return { kind: 'approval', calls, always: lasting === undefined ? null : always }
    }
    default: {
      const calls = callsOf(String(id), tool, input, false, new Set())
      const these = calls.map(({ name }) => name)
      const always: AlwaysAllowed = { kind: 'these', these, session: true }
      return { kind: 'approval', calls, always: lasting === undefined ? null : always }
    }
  }
}

/**
 * What Codex's app server is answered to a request of its own (see
 * `codexAsk`). Saying no stops the turn, as it does in the terminal; to a
 * question there is no such answer, so that the turn is to be stopped
 * itself: `null`.
 */
export function codexReply(ask: ChatViewAsk, answer: ChatViewAnswer): unknown {
  const lasting = answer.allow && answer.always === true ? ask.suggestions[0] : undefined
  switch (ask.tool) {
    case 'questions': {
      if (!answer.allow) return null
      const answers = listOf(ask.input.questions).map(({ id, question, options }) => {
        const given = answer.answers?.[textOf(question)] ?? ''
        const offered = listOf(options).some(({ label }) => label === given)
        const said = offered ? given : `user_note: ${given}`
        return [textOf(id), { answers: given === '' ? [] : [said] }]
      })
      return { answers: Object.fromEntries(answers) }
    }
    case 'mcpToolCall':
      return {
        action: answer.allow ? 'accept' : 'cancel',
        content: null,
        _meta: lasting === undefined ? null : { persist: lasting },
      }
    default:
      return { decision: answer.allow ? (lasting ?? 'accept') : 'cancel' }
  }
}

/**
 * The questions Codex asks while it goes on, which it takes the answers to as
 * a message (see `codexAnswers`); `null` for an item that has none.
 */
export function codexQuestions(value: unknown): Omit<ChatViewAsk, 'id' | 'agent'> | null {
  const item = fieldsOf(value)
  const questions = listOf(item.questions).map(({ title, options }) => ({
    question: textOf(title),
    header: '',
    options: (Array.isArray(options) ? options : []).map((label) => ({
      label: textOf(label),
      description: '',
    })),
  }))
  if (item.type !== 'agentMessage' || questions.length === 0) return null
  return { tool: 'questions', input: { item: item.id, questions }, suggestions: [] }
}

/** The message that answers questions Codex asked while it went on, as its terminal writes it. */
export function codexAnswers(ask: ChatViewAsk, answers: Readonly<Record<string, string>>): string {
  const replies = listOf(ask.input.questions).map(({ question }, index) => ({
    answer: answers[textOf(question)] ?? '',
    question,
    questionItemId: JSON.stringify(['request_user_input_async', ask.input.item, index]),
  }))
  return `<${ANSWERS}>\n${JSON.stringify(replies)}\n</${ANSWERS}>`
}
