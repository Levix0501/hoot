// Hoot's plugin for Claude Code, which tells Hoot what the info bar under a
// Claude Code session of Hoot's shows: the model the session runs and its
// effort level, and how full its context window is. Hoot gives it to every
// Claude Code session it starts, with --plugin-dir, and Claude Code runs it
// in the session's own process, as a mod. Each time any of that changes, it
// writes all of it, as JSON, to the file HOOT_INFO_BAR_FILE names, which Hoot
// reads while the bar shows. Claude Code tells a mod the effort level only as
// a request goes out, so until the first, the plugin reports the one Hoot
// started the session at, which HOOT_INFO_BAR_EFFORT names where Hoot picked
// one. It shows nothing and changes nothing in Claude
// Code, and in a Claude Code that runs it without that variable it does
// nothing at all. It hooks no event Claude Code 2.1.295, the oldest Claude
// Code Hoot runs, does not have: a mod that names one fails to load there,
// and says so in the session.

/** The variable that names the file the plugin writes, in the Claude Code sessions Hoot starts. */
export const INFO_BAR_FILE = 'HOOT_INFO_BAR_FILE'

/** The variable that names the effort level Hoot starts a session at, where Hoot picks one. */
export const INFO_BAR_EFFORT = 'HOOT_INFO_BAR_EFFORT'

/** How full a context window is, as Claude Code's status line counts it. */
export interface ContextFill {
  /**
   * In percent of the part of the window that counts towards compacting the
   * conversation, as `/context` counts it too.
   */
  percent: number
  /** The tokens in it: those its last answer was answered over. */
  tokens: number
  /** How many tokens the part of the window has that it is in percent of; `null` where that is not told. */
  window: number | null
}

/** What the plugin writes to the file: what the info bar shows, as far as the session goes. */
export interface InfoBarReport {
  /** The model the session runs, by its id; `null` before Claude Code says. */
  model: string | null
  /** That model's name as Claude Code shows it, such as `Opus 5.5`, where Claude Code gives one. */
  modelLabel: string | null
  /**
   * The effort level of the session's last request, such as `high`, `null`
   * for a model that takes none; before its first, the one Hoot started the
   * session at, where Hoot picked one, else `null`.
   */
  effort: string | null
  /** How full the context window is; `null` before the conversation's first answer. */
  context: ContextFill | null
}

/** What the plugin reads of `$.session.usage()`, with or without its breakdown. */
export interface SessionUsage {
  context?: {
    tokens?: number
    percent?: number
    window?: number
    breakdown?: { percentage?: number; maxTokens?: number; modelLabel?: string }
  }
}

/**
 * How full the context window is, as `usage` tells it: against the part of
 * the window that counts towards compacting, which only the breakdown
 * tells, or without one, against the whole window. `null` before the live
 * window's first answer: in a conversation just begun, cleared or compacted.
 */
export function contextFill(usage: SessionUsage): ContextFill | null {
  const context = usage.context
  const tokens = context?.tokens
  const percent = context?.breakdown?.percentage ?? context?.percent
  const window = context?.breakdown?.maxTokens ?? context?.window ?? null
  return tokens === undefined || percent === undefined ? null : { percent, tokens, window }
}

/** The part of Claude Code's mods API the plugin calls. */
interface Api {
  env: { get(name: string): Promise<string | undefined> | string | undefined }
  fs: { write(path: string, text: string): Promise<unknown> }
  session: {
    model(): Promise<string>
    usage(args?: { breakdown: 'summary' }): Promise<SessionUsage>
  }
}

type Next<E, R> = (event: E) => R

/** A `turn.step` event, as far as the plugin reads it. */
interface TurnStepEvent {
  effort?: unknown
  /** Set in a subagent's request, absent in one of the session's own agent. */
  agentId?: unknown
}

type Hook<E, R> = ($: Api, event: E, next: Next<E, R>) => R
type StreamHook<E> = (
  $: Api,
  event: E,
  next: Next<E, AsyncIterable<unknown>>,
) => AsyncGenerator<unknown, unknown, unknown>

interface On {
  (event: 'session.start', hook: Hook<unknown, Promise<unknown>>): void
  (event: 'session.measure', hook: Hook<unknown, Promise<unknown>>): void
  (event: 'turn.step', hook: StreamHook<TurnStepEvent>): void
}

// What the plugin knows and has written, for the session it runs in. Claude
// Code takes `$` only in a hook, or in a function declared at the top of the
// file that a hook passes it to, so these are the module's own.
/** What the plugin knows of the session, which it writes. */
const state: InfoBarReport = { model: null, modelLabel: null, effort: null, context: null }
/** The file the plugin writes; `null` in a session Hoot did not start, `undefined` before it looked. */
let file: string | null | undefined
/** Whether the plugin has looked for the effort level the session starts at. */
let lookedForStartEffort = false
/** Whether a request of the session's own agent has gone out, which tells its effort level. */
let stepped = false
/** What the plugin wrote last. */
let written = ''
/** The write under way, which the next waits for, so that the file ends with the last. */
let writing: Promise<void> = Promise.resolve()

/** The file the plugin writes; `null` in a session Hoot did not start. */
async function infoBarFile($: Api): Promise<string | null> {
  file ??= (await $.env.get('HOOT_INFO_BAR_FILE')) || null
  return file
}

/**
 * The effort level the session starts at, as far as the plugin can tell
 * before its first request: the one Hoot started it at, where Hoot picked
 * one; `null` where CLAUDE_CODE_EFFORT_LEVEL is set, as Claude Code takes
 * that one over any other.
 */
async function startEffort($: Api): Promise<string | null> {
  if (await $.env.get('CLAUDE_CODE_EFFORT_LEVEL')) return null
  return (await $.env.get('HOOT_INFO_BAR_EFFORT')) || null
}

/**
 * Reports what the plugin knows as the session starts or is measured: the
 * first time, with the effort level the session starts at, unless a request
 * told the one it sent meanwhile.
 */
async function report($: Api): Promise<void> {
  if ((await infoBarFile($)) === null) return
  if (!lookedForStartEffort) {
    lookedForStartEffort = true
    const effort = await startEffort($)
    if (!stepped) state.effort = effort
  }
  await measure($)
  await save($)
}

/** Writes `text` to `path` once the write `before` is done. */
async function writeAfter(
  $: Api,
  before: Promise<void>,
  path: string,
  text: string,
): Promise<void> {
  await before
  try {
    await $.fs.write(path, text)
  } catch {
    // The next change writes again.
  }
}

/** Writes what the plugin knows, when it changed, once the writes before are done. */
async function save($: Api): Promise<void> {
  const text = JSON.stringify(state)
  if (file === null || file === undefined || text === written) return
  written = text
  const write = writeAfter($, writing, file, text)
  writing = write
  await write
}

/**
 * Reads the session's model and the context window again: as the session
 * starts, as each request goes out and after each answer.
 */
async function measure($: Api): Promise<void> {
  try {
    state.model = (await $.session.model()) || state.model
    const usage = await $.session.usage({ breakdown: 'summary' })
    state.context = contextFill(usage)
    state.modelLabel = usage.context?.breakdown?.modelLabel ?? state.modelLabel
  } catch {
    // What the plugin knew stays.
  }
}

/**
 * A request of the session's own agent goes out: what the bar shows takes its
 * effort level, and the context window as far as the conversation went.
 */
async function step($: Api, event: TurnStepEvent): Promise<void> {
  try {
    if (event.agentId !== undefined || (await infoBarFile($)) === null) return
    stepped = true
    const effort = event.effort
    state.effort = typeof effort === 'string' || typeof effort === 'number' ? String(effort) : null
    await measure($)
    await save($)
  } catch {
    // The bar shows what it can.
  }
}

export function register(on: On): void {
  on('session.start', async ($, event, next) => {
    const answer = await next(event)
    try {
      await report($)
    } catch {
      // The bar shows what it can.
    }
    return answer
  })

  on('session.measure', async ($, event, next) => {
    try {
      await report($)
    } catch {
      // The bar shows what it can.
    }
    return next(event)
  })

  on('turn.step', async function* ($, event, next) {
    // Beside the request, which it does not hold up.
    const stepping = step($, event)
    const result = yield* next(event)
    await stepping
    return result
  })
}
