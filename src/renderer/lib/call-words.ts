import type { ToolCall } from '../../shared/chat-view'
import { unmarked } from './plain-markdown'

/** What a call does, by the messages that say so (see `chatView.doing` and `chatView.did`, and `chatView.subagent`). */
export type Verb =
  | 'run'
  | 'agent'
  | 'read'
  | 'edit'
  | 'create'
  | 'delete'
  | 'search'
  | 'fetch'
  | 'skill'
  | 'script'
  | 'todos'
  | 'readTodos'

/** A tool call in words. */
export interface CallWords {
  /** `null` where `what` says it all, as the name of a tool does. */
  verb: Verb | null
  /** What it does that to, such as a file; empty while the agent has yet to write that, or where the verb says it all. */
  what: string
  /** The files it does that to, where it changes several at once, in place of `what`. */
  files?: readonly string[]
  /** What else there is to say of it, such as the server of its tool. */
  more: string
  isCode: boolean
}

/** What the tools do, by the names their calls have. */
const VERBS: Readonly<Record<string, Verb | undefined>> = {
  Bash: 'run',
  PowerShell: 'run',
  Shell: 'run',
  Agent: 'agent',
  Task: 'agent',
  Read: 'read',
  List: 'read',
  'View image': 'read',
  Edit: 'edit',
  MultiEdit: 'edit',
  NotebookEdit: 'edit',
  Write: 'edit',
  Delete: 'delete',
  Glob: 'search',
  Find: 'search',
  Grep: 'search',
  Search: 'search',
  WebSearch: 'search',
  'Web search': 'search',
  WebFetch: 'fetch',
  Skill: 'skill',
  Script: 'script',
  Plan: 'todos',
  TodoWrite: 'todos',
  TaskCreate: 'todos',
  TaskUpdate: 'todos',
  TaskGet: 'readTodos',
  TaskList: 'readTodos',
}

/** The tools of a search for words, not for a pattern. */
const WORD_TOOLS = new Set(['WebSearch', 'Web search'])

/** The tools whose calls are what the agent says in them to the user. */
const TOLD_TOOLS = new Set(['AskUserQuestion', 'ExitPlanMode'])

/** Whether a tool has another agent do something. */
export function isAgentTool(name: string): boolean {
  return VERBS[name] === 'agent'
}

/** The path of a file, from the session's folder on where it is in it. */
export function pathIn(folder: string, file: string): string {
  const inFolder = file.startsWith(folder) && /^[\\/]/.test(file.slice(folder.length))
  return inFolder ? file.slice(folder.length + 1) : file
}

/** What stands between where a file was and where a call moved it. */
const MOVED = ' → '

/** What a call is for on one line: what it says, or its file, and where that went. */
export function callSubject({ subject, file }: ToolCall, folder: string): string {
  if (file === null) return subject
  const paths = subject === file ? [file] : subject.split(MOVED)
  return paths.map((path) => pathIn(folder, path)).join(MOVED)
}

/** A path as its last name and the folder of that. */
export function splitPath(path: string): { name: string; place: string } {
  const end = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  return { name: path.slice(end + 1), place: path.slice(0, Math.max(0, end)) }
}

/** The address of a page as it is read; `null` for what is none. */
export function pageOf(address: string): string | null {
  if (!/^https?:\/\//.test(address) || !URL.canParse(address)) return null
  const { host, pathname, search } = new URL(address)
  return `${host.replace(/^www\./, '')}${pathname}${search}`.replace(/\/$/, '')
}

/** The name of a tool as words: `Take screenshot` for `take_screenshot`, `Task stop` for `TaskStop`. */
function toolWords(name: string): string {
  const words = name
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/**
 * A command on one line, no more of it than the widest line shows. The
 * session's folder, which can take most of that, is `…` in it, and that it
 * first goes there, where it runs anyway, is left out.
 */
function oneLine(command: string, folder: string): string {
  const start = command.trim().slice(0, 1_000)
  const short =
    folder.length < 2
      ? start
      : start.replaceAll(folder, (found, at: number) => {
          // Not in the path of something else, such as a folder with a longer name.
          const [before, after] = [start.charAt(at - 1), start.charAt(at + found.length)]
          return /[\w.~/-]/.test(before) || /[\w.-]/.test(after) ? found : '…'
        })
  return short.replace(/^cd (["']?)…\/?\1\s*(?:&&|;|\n)\s*/, '').replace(/\s+/g, ' ')
}

/** What a call does, in words. */
export function callWords(call: ToolCall, folder: string): CallWords {
  const { name: tool, subject, file, lines, parts, changes, writing = false } = call
  const said = unmarked(subject)
  const told = { verb: null, what: said, more: '', isCode: false }
  if (changes !== undefined) {
    const each = changes.map((change) => callWords(change, folder))
    const [first] = each
    return {
      verb: each.every((one) => one.verb === first!.verb) ? first!.verb : 'edit',
      what: '',
      files: [...new Set(each.map(({ what }) => what))],
      more: '',
      isCode: true,
    }
  }
  if (TOLD_TOOLS.has(tool) && subject !== '') return told
  const [given] = parts
  // A tool of no kind of its own can be given a command too.
  const verb = VERBS[tool] ?? (given?.kind === 'command' ? 'run' : undefined)
  if (verb === undefined) {
    const [server, ofServer] = tool.split(': ', 2) as [string, string?]
    return ofServer === undefined
      ? { ...told, what: toolWords(tool), more: callSubject(call, folder) }
      : { ...told, what: toolWords(ofServer), more: subject || server }
  }
  const doing = (what: string, does: Verb = verb): CallWords =>
    // What nobody will say any more.
    what === '' && !writing
      ? { ...told, what: toolWords(tool) }
      : { verb: does, what, more: '', isCode: !WORD_TOOLS.has(tool) }

  if (verb === 'agent') return { ...told, verb }
  if (verb === 'script' || verb === 'todos' || verb === 'readTodos') {
    return { ...told, verb, what: '', more: said }
  }
  if (verb === 'skill') return { ...doing(subject), isCode: false }
  if (verb === 'run')
    return doing(oneLine(given?.kind === 'command' ? given.text : subject, folder))
  const page = pageOf(subject)
  if (page !== null) return doing(page, 'fetch')
  if (tool === 'List') {
    const listed = subject === '' || subject === '.' ? folder : subject
    return doing(listed === folder ? splitPath(folder).name : pathIn(folder, listed))
  }
  if (file === null) return doing(subject)
  if (subject !== file && subject.includes(MOVED)) return doing(callSubject(call, folder))
  // A file that was not there is all there is of the call.
  const isNew = tool === 'Write' && lines !== null && !parts.some(({ kind }) => kind === 'patch')
  return doing(pathIn(folder, file), isNew ? 'create' : verb)
}
