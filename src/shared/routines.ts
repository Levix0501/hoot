import type { ChatInfo, SavedSessionInfo } from './chats'
import { searchable } from './search'

/**
 * Where a project-scoped routine launches its session: in the project's own
 * folder (`local`), or in a fresh Git worktree (`worktree`). Ignored when
 * `projectId` is `null` (runs without a project, as a chat).
 */
export const ROUTINE_TARGETS = ['local', 'worktree'] as const
export type RoutineTarget = (typeof ROUTINE_TARGETS)[number]

/** A user-defined repeatable instruction that Hoot hands to an agent on demand. */
export interface Routine {
  id: number
  name: string
  /** Instructions sent to the agent as the session's first message. */
  prompt: string
  /** Project id the routine belongs to, or `null` when it is global (no project). */
  projectId: number | null
  /** Session location when `projectId !== null`. */
  target: RoutineTarget
  /** Configured Hoot agent id, or `null` to use the current default agent. */
  agentId: string | null
  pinned: boolean
  /** Unix ms timestamp of the most recent run, or `null` before first run. */
  lastRunAt: number | null
  createdAt: number
  updatedAt: number
}

/** Editable fields of a routine, for creation and updates. */
export interface RoutineDraft {
  name: string
  prompt: string
  projectId: number | null
  target: RoutineTarget
  agentId: string | null
  pinned: boolean
}

export type RoutineChanges = Partial<RoutineDraft>

/** A routine created, changed, or duplicated, or why not. */
export type RoutineResult = { ok: true; routine: Routine } | { ok: false; message: string }

/** Whether a routine was deleted, or why not. */
export type DeleteRoutineResult = { ok: true } | { ok: false; message: string }

/** Request to run a routine with a resolved Hoot agent. */
export interface RunRoutineRequest {
  routineId: number
  agentId: string
}

/** Outcome of launching a routine: the opened chat or saved session, and the updated routine. */
export type RunRoutineResult =
  | {
      ok: true
      kind: 'chat'
      chat: ChatInfo
      routine: Routine
    }
  | {
      ok: true
      kind: 'saved-session'
      session: SavedSessionInfo
      worktreePath: string | null
      branch: string | null
      warning: string | null
      routine: Routine
    }
  | { ok: false; message: string }

export const ROUTINE_NAME_MAX_LENGTH = 120
export const ROUTINE_PROMPT_MAX_LENGTH = 200_000

/** Trims a routine name and collapses line breaks into spaces. */
export function normalizeRoutineName(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, ROUTINE_NAME_MAX_LENGTH)
}

/**
 * Formats a routine's Markdown prompt for plain-text card previews: turns
 * unescaped `<br>` hard-break tags and trailing two-space line breaks into
 * newlines, collapses blank lines, and trims outer whitespace.
 */
export function routinePromptPreview(prompt: string): string {
  return prompt
    .replace(/\r\n?/g, '\n')
    .replace(/(?<!\\)<br\s*\/?>/gi, '\n')
    .replace(/ {2,}\n/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim()
}

/** Whether a routine draft has enough information to be saved. */
export function isRoutineValid(draft: Pick<RoutineDraft, 'name' | 'prompt'>): boolean {
  return normalizeRoutineName(draft.name) !== '' && draft.prompt.trim() !== ''
}

/** Default draft for creating a new routine, optionally pre-bound to a project. */
export function emptyRoutineDraft(projectId: number | null = null): RoutineDraft {
  return {
    name: '',
    prompt: '',
    projectId,
    target: 'local',
    agentId: null,
    pinned: false,
  }
}

export interface RoutineFilter {
  /** Selected project choices (`null` matches global routines). Empty matches all. */
  projects?: readonly (number | null)[]
  /** Agent id filter: `undefined`/`null` = all, `'default'` = default agent only, or an agent id. */
  agent?: string | 'default' | null
  query?: string
}

/** Filters routines by project, agent and free-text query. */
export function filterRoutines(routines: readonly Routine[], filter: RoutineFilter): Routine[] {
  const projects = filter.projects ?? []
  const query = searchable((filter.query ?? '').trim())

  return routines.filter((routine) => {
    if (projects.length > 0 && !projects.includes(routine.projectId)) return false
    if (filter.agent !== undefined && filter.agent !== null) {
      if (filter.agent === 'default') {
        if (routine.agentId !== null) return false
      } else if (routine.agentId !== filter.agent) {
        return false
      }
    }
    if (query !== '') {
      const haystack = searchable(`${routine.name}\n${routine.prompt}`)
      if (!haystack.includes(query)) return false
    }
    return true
  })
}

/** Sorts routines with pinned items first, then most recently run/updated, then creation order. */
export function sortRoutines(routines: readonly Routine[]): Routine[] {
  return routines.toSorted((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
    const aRecent = Math.max(a.lastRunAt ?? 0, a.updatedAt)
    const bRecent = Math.max(b.lastRunAt ?? 0, b.updatedAt)
    if (aRecent !== bRecent) return bRecent - aRecent
    return a.id - b.id
  })
}
