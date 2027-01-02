import type { ChatViewItem, Todo, ToolCall, ToolPart } from '../../shared/chat-view'

/** The agent's checklist as it stands now, docked over the message box. */
export interface LiveTaskList {
  /** All items from the latest snapshot, in order (including any `dropped` items). */
  todos: readonly Todo[]
  /** Active (non-dropped) items used for progress counts and the segmented bar. */
  active: readonly Todo[]
  /** Count of `done` items. */
  done: number
  /** Count of non-dropped items (`active.length`). */
  total: number
  /** True when `total > 0 && done === total`. */
  allDone: boolean
  /** The first `now` item, else the first `open` item, else `null` when all are done. */
  current: Todo | null
}

/** The tools that author or replace the full checklist. */
export const TODO_LIST_TOOLS: ReadonlySet<string> = new Set([
  'TodoWrite',
  'Plan',
  'TaskCreate',
  'TaskUpdate',
  'TaskList',
])

/** How many turns an unfinished list may stay up after its last update before it is hidden as stale. */
export const STALE_AFTER_TURNS = 3

/** What the selector takes beside the conversation's items. */
export interface LiveTaskOptions {
  /** Whether a message of the user's that does not wait for the agent is on its way. */
  hasPendingTurn?: boolean
}

/**
 * The latest checklist an agent reported in `items`, as it shows now; `null`
 * where there is none, it was cleared, or it is too old to show. A snapshot
 * still being written or one that failed does not count, so the card does not
 * flicker as the tool's arguments stream in.
 */
export function liveTaskList(
  items: readonly ChatViewItem[],
  { hasPendingTurn = false }: LiveTaskOptions = {},
): LiveTaskList | null {
  let turnsAfter = hasPendingTurn ? 1 : 0
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index]!
    if (item.kind === 'message') {
      turnsAfter += 1
      continue
    }
    if (item.kind !== 'calls') continue
    for (let at = item.calls.length - 1; at >= 0; at -= 1) {
      const call = item.calls[at]!
      // A failed call did not take effect, and one still being written must not flicker.
      if (call.status === 'failed' || call.writing === true) continue
      const part = todosIn(call)
      if (part !== undefined) {
        // A list without items clears the card as a tool that leaves no list does.
        return part.todos.length === 0 ? null : visibleTasks(part.todos, turnsAfter)
      }
      // A completed checklist tool with no todos part means the agent cleared the list.
      if (call.status === 'done' && TODO_LIST_TOOLS.has(call.name)) return null
    }
  }
  return null
}

/** What the call shows of the agent's list, where it shows any. */
function todosIn(call: ToolCall): Extract<ToolPart, { kind: 'todos' }> | undefined {
  return call.parts.findLast(
    (part): part is Extract<ToolPart, { kind: 'todos' }> => part.kind === 'todos',
  )
}

/** The list as it shows `turnsAfter` the turn that reported it, or `null` once it should be hidden. */
function visibleTasks(todos: readonly Todo[], turnsAfter: number): LiveTaskList | null {
  const active = todos.filter((todo) => todo.status !== 'dropped')
  if (active.length === 0) return null
  const done = active.filter((todo) => todo.status === 'done').length
  const total = active.length
  const allDone = done === total
  // A finished list stays for the rest of its turn, and an unfinished one for a couple after.
  if (allDone ? turnsAfter >= 1 : turnsAfter >= STALE_AFTER_TURNS) return null
  const current =
    active.find((todo) => todo.status === 'now') ??
    active.find((todo) => todo.status === 'open') ??
    null
  return { todos, active, done, total, allDone, current }
}
