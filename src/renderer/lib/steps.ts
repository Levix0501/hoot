import type { ChatViewContent, ChatViewItem, Thought, ToolCall } from '../../shared/chat-view'
import { firstLine, perFile } from '../../shared/conversation-parts'
import type { Messages } from '../../shared/i18n/messages'
import { callWords, isAgentTool, splitPath, type CallWords } from './call-words'
import { unmarked } from './plain-markdown'

/** A step an agent takes: a tool it calls, or what it thinks before that. */
export type Step = ToolCall | Thought

/** The steps an agent took one after the other, with nothing between them that it wrote. */
export interface StepsItem {
  kind: 'steps'
  /** The id of the first. */
  id: string
  steps: readonly Step[]
}

/** One or more subagent calls started next to each other, shown as standalone cards. */
export interface SubagentsItem {
  kind: 'subagents'
  /** The id of the first subagent call. */
  id: string
  calls: readonly ToolCall[]
}

/** Something of the conversation, with the steps in it put together. */
export type ShownItem =
  | StepsItem
  | SubagentsItem
  | Exclude<ChatViewItem, { kind: 'calls' | 'thought' }>

export function isThought(step: Step): step is Thought {
  return !('parts' in step)
}

/** What the agent says a step is for, which only a command comes with, once it is written; empty for nothing. */
export function purposeOf(step: Step): string {
  if (isThought(step) || step.writing) return ''
  const [given] = step.parts
  return given?.kind === 'command' ? (given.purpose ?? '') : ''
}

/** What it says `steps` are for, each thing once, in their order. */
export function purposesOf(steps: readonly Step[]): string[] {
  return [...new Set(steps.map(purposeOf))].filter((purpose) => purpose !== '')
}

/** The tools called in `steps`. */
export function callsIn(steps: readonly Step[]): ToolCall[] {
  return steps.filter((step): step is ToolCall => !isThought(step))
}

/** `items` with those of the steps an agent took one after the other put together, subagent calls grouped as cards of their own, and `more` after them. */
export function withSteps(
  items: readonly ShownItem[],
  more: readonly ChatViewItem[],
): readonly ShownItem[] {
  const shown = [...items]
  const pushStep = (id: string, step: Step) => {
    const last = shown.at(-1)
    if (last?.kind !== 'steps') shown.push({ kind: 'steps', id, steps: [step] })
    else shown[shown.length - 1] = { ...last, steps: [...last.steps, step] }
  }
  const pushSubagent = (call: ToolCall) => {
    const last = shown.at(-1)
    if (last?.kind !== 'subagents') shown.push({ kind: 'subagents', id: call.id, calls: [call] })
    else shown[shown.length - 1] = { ...last, calls: [...last.calls, call] }
  }
  for (const item of more) {
    if (item.kind === 'thought') {
      pushStep(item.id, item)
      continue
    }
    if (item.kind !== 'calls') {
      shown.push(item)
      continue
    }
    for (let index = 0; index < item.calls.length; index += 1) {
      const call = item.calls[index]!
      if (isAgentTool(call.name)) pushSubagent(call)
      else pushStep(index === 0 ? item.id : call.id, call)
    }
  }
  return shown
}

/** The sentences of a text, of which only the first is asked for. */
const sentences = new Intl.Segmenter(undefined, { granularity: 'sentence' })

/** What a thought is about, by its first line: what stands in bold at its start, as a title does, or else its first sentence. */
export function thoughtTitle({ text }: Thought): string {
  const line = firstLine(text).replace(/^(?:[>*-]\s+)+/, '')
  const title = /^\*\*(.+?)\*\*/.exec(line)?.[1]
  const [first] = title === undefined ? sentences.segment(line) : []
  return unmarked(title ?? first?.segment ?? '')
}

/** The last of `calls` by the time they began, or ended, or, where that is not known, by their order. */
function lastBy(calls: readonly ToolCall[], time: 'began' | 'ended'): ToolCall | null {
  return calls.reduce<ToolCall | null>((last, call) => {
    const [before, now] = [last?.[time], call[time]]
    return before !== undefined && now !== undefined && now < before ? last : call
  }, null)
}

/**
 * The call an agent that goes on in these steps is at: the one that began last
 * of those that run, sooner one that is on its way than one it still writes,
 * or, between two of them, the one that was done last.
 */
export function currentCall(steps: readonly Step[]): ToolCall | null {
  const calls = callsIn(steps)
  const running = calls.filter(({ status }) => status === 'running')
  const written = running.filter(({ writing }) => !writing)
  return lastBy(written, 'began') ?? lastBy(running, 'began') ?? lastBy(calls, 'ended')
}

/** What steps have in common that are counted together. */
type Kind =
  | 'run'
  | 'agent'
  | 'read'
  | 'edit'
  | 'create'
  | 'delete'
  | 'search'
  | 'fetch'
  | 'todos'
  | 'other'

function kindOf({ verb }: CallWords): Kind {
  switch (verb) {
    case null:
    case 'skill':
      return 'other'
    case 'script':
      return 'run'
    case 'readTodos':
      return 'todos'
    default:
      return verb
  }
}

/** Something an agent did in a run of steps, as the line of that says it. */
export interface Deed {
  text: string
  /** How many lines of files it changed. */
  added: number
  removed: number
}

/** Something it did without a count of lines. */
const plain = (text: string): Deed => ({ text, added: 0, removed: 0 })

/** Paths by their last names, those that have the same one by their folders too. */
function namesOf(paths: readonly string[]): string[] {
  const split = paths.map(splitPath)
  return split.map(({ name, place }, index) => {
    const isAlone = split.every((other, at) => at === index || other.name !== name)
    const folder = splitPath(place).name
    return isAlone || folder === '' ? name : `${folder}/${name}`
  })
}

/** How many files a line names, of those that the same was done to. */
const NAMED_FILES = 2

/** Some of what a line says; `isCode` for what is in the font of code, as a command or the name of a file is. */
export interface Piece {
  text: string
  isCode: boolean
}

/** Files, by their paths, as a line says them: the first by their names, and how many others there are. */
export function namedFiles(
  files: readonly string[],
  { andMore, betweenNames }: Messages['chatView'],
): Piece[] {
  const names = namesOf(files.slice(0, NAMED_FILES)).flatMap((name, index): Piece[] => [
    ...(index === 0 ? [] : [{ text: betweenNames, isCode: false }]),
    { text: name, isCode: true },
  ])
  const others = files.length - NAMED_FILES
  if (others <= 0) return names
  return andMore(names, others).flatMap((part) =>
    Array.isArray(part) ? part : { text: String(part), isCode: false },
  )
}

/** What a step does, or did, in words: what it does that to is for `showWhat` to draw. */
export function stepWords<T>(
  step: Step,
  folder: string,
  messages: Messages['chatView'],
  showWhat: (what: readonly Piece[]) => T,
): readonly (string | T)[] {
  const { doing, did, starts, thinks, thought, subagent } = messages
  if (isThought(step)) {
    const label = step.status === 'running' ? thinks : thought
    return [`${label} `, showWhat([{ text: thoughtTitle(step), isCode: false }])]
  }
  const { verb, what, files, more, isCode } = callWords(step, folder)
  const besides = more === '' ? [] : [' ', showWhat([{ text: more, isCode: false }])]
  if (verb === null) return [what, ...besides]
  if (verb === 'agent') return [`${subagent} `, showWhat([{ text: what, isCode }])]
  const about = files === undefined ? [{ text: what, isCode }] : namedFiles(files, messages)
  if (files === undefined && what === '' && verb in starts) {
    return [starts[verb as keyof typeof starts]]
  }
  const say = (step.status === 'running' ? doing : did)[verb]
  return typeof say === 'string' ? [say, ...besides] : say(showWhat(about))
}

/** The same as one text. */
export function stepText(step: Step, folder: string, words: Messages['chatView']): string {
  return stepWords(step, folder, words, (what) => what.map(({ text }) => text).join(''))
    .join('')
    .trim()
}

/**
 * What an agent did in a run of steps: each kind of thing once, in the order
 * it began with them, with the files it did that to, or how often it did it. A
 * command that is alone among them is by what it is for, where it says that.
 * What it thought is of no account beside the rest.
 */
export function deedsOf(
  steps: readonly Step[],
  folder: string,
  messages: Messages['chatView'],
): Deed[] {
  const { did, times } = messages
  const kinds = new Map<Kind, { call: ToolCall; words: CallWords }[]>()
  /** The files that were not there before, which stay new however often they are changed. */
  const created = new Set<string>()
  for (const call of callsIn(steps).flatMap(perFile)) {
    const words = callWords(call, folder)
    let kind = kindOf(words)
    if (kind === 'create') created.add(words.what)
    if (kind === 'edit' && created.has(words.what)) kind = 'create'
    const same = kinds.get(kind)
    if (same === undefined) kinds.set(kind, [{ call, words }])
    else same.push({ call, words })
  }
  return [...kinds].map(([kind, calls]): Deed => {
    switch (kind) {
      case 'todos':
        return plain(calls.some((one) => one.words.verb === 'todos') ? did.todos : did.readTodos)
      case 'run': {
        const [first] = calls
        const purpose = calls.length === 1 && first !== undefined ? purposeOf(first.call) : ''
        return plain(purpose === '' ? times.run(calls.length) : purpose)
      }
      case 'agent':
      case 'search':
      case 'fetch':
      case 'other':
        return plain(times[kind](calls.length))
      default: {
        const files = [...new Set(calls.map((one) => one.words.what))]
        const names = namedFiles(files, messages).map(({ text }) => text)
        const lines = calls.map((one) => one.call.lines ?? { added: 0, removed: 0 })
        return {
          text: did[kind](names.join('')).join(''),
          added: lines.reduce((sum, { added }) => sum + added, 0),
          removed: lines.reduce((sum, { removed }) => sum + removed, 0),
        }
      }
    }
  })
}

/** What an agent is at, which the end of its conversation says. */
export type Doing =
  /** Nothing that shows. */
  | 'working'
  /** A tool of no kind of its own. */
  | 'calling'
  | 'thinking'
  | 'writing'
  | 'searching'
  /** Writing what came before down in short, to go on from. */
  | 'compacting'
  | 'awaitsApproval'
  | 'awaitsAnswer'
  | 'awaitsTasks'
  | { is: 'running' | 'reading' | 'editing' | 'fetching'; count: number }

const DOING = {
  run: 'running',
  read: 'reading',
  edit: 'editing',
  create: 'editing',
  delete: 'editing',
  fetch: 'fetching',
} as const satisfies Partial<Record<Kind, unknown>>

/** What an agent is at that has taken `steps` last: the call it began last of those that run, with how many others of its kind do. */
function doingIn(steps: readonly Step[], folder: string): Doing {
  const running = callsIn(steps)
    .flatMap(perFile)
    .filter(({ status }) => status === 'running')
  const kinds = running.map((call) => kindOf(callWords(call, folder)))
  const kind = kinds.at(-1)
  if (kind === 'search') return 'searching'
  if (kind === undefined) return 'working'
  if (kind === 'agent' || kind === 'todos' || kind === 'other') return 'calling'
  const is = DOING[kind]
  return {
    is,
    count: kinds.filter((other) => other in DOING && DOING[other as keyof typeof DOING] === is)
      .length,
  }
}

/** What an agent is at by what is known of it, with `last` at the end of the conversation; `null` for nothing. */
export function doingOf(
  { status, turn, hadTurn, compacting, waitingFor, thought, answer, calls, asks }: ChatViewContent,
  last: ShownItem | undefined,
  folder: string,
  isQuestion: (ask: ChatViewContent['asks'][number]) => boolean,
): Doing | null {
  if (status === 'idle') return null
  if (status === 'waiting') {
    // Claude Code says that it waits before what it asks is known here, which it may ask in its terminal alone.
    const [ask] = asks
    const asksLeave = ask === undefined ? waitingFor === 'permission prompt' : !isQuestion(ask)
    return asksLeave ? 'awaitsApproval' : 'awaitsAnswer'
  }
  if (compacting) return 'compacting'
  // Outside of a turn it can be at something else too, as a hook of the user's.
  if (turn === null) return hadTurn ? 'awaitsTasks' : 'working'
  if (thought !== null && thought.ended === undefined) return 'thinking'
  if (answer !== null && calls.length === 0) return 'writing'
  if (last?.kind === 'subagents') {
    return last.calls.some(({ status: s }) => s === 'running') ? 'calling' : 'working'
  }
  return last?.kind === 'steps' ? doingIn(last.steps, folder) : 'working'
}

/** Whether the last that came of an agent, with `last` at the end of the conversation, is something it wrote, or thought: its next step is to come. */
export function endsInWords(
  { answer, calls }: ChatViewContent,
  last: ShownItem | undefined,
): boolean {
  if (answer !== null && calls.length === 0) return true
  return last?.kind === 'steps' ? isThought(last.steps.at(-1)!) : last?.kind === 'prose'
}
