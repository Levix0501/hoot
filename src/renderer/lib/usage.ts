import type { Project } from '../../shared/ipc'
import type { ProcessUsage, UsageSample } from '../../shared/usage'
import type { AppState, UiSession } from '../store/app-store'

const MIB = 1_024 ** 2
const GIB = 1_024 ** 3

/**
 * Memory in bytes, in MB below 1000 MB and in GB from there, so that it
 * never takes four digits: `345 MB`, `1.2 GB`.
 */
export function formatMemory(bytes: number): string {
  const megabytes = Math.round(bytes / MIB)
  return megabytes < 1_000 ? `${megabytes} MB` : `${(bytes / GIB).toFixed(1)} GB`
}

/** A share of the processor in percent, whole; nothing while it is not known yet. */
export function formatCpu(cpu: number | null): string {
  return cpu === null ? '' : `${Math.round(cpu)}%`
}

/** The computer's memory in use and all of it, in GB: `15.8 / 24 GB`. */
export function formatSystemMemory(system: UsageSample['system']): string {
  return `${(system.used / GIB).toFixed(1)} / ${Number((system.total / GIB).toFixed(1))} GB`
}

/** All the memory Hoot is behind: its own, its OpenCode servers' and its sessions'. */
export function totalMemory(sample: UsageSample): number {
  let memory = sample.app.memory + (sample.openCode?.memory ?? 0)
  for (const session of Object.values(sample.sessions)) memory += session.memory
  return memory
}

/** A running session, and what the look found it uses. */
export interface UsageRow {
  session: UiSession
  name: string
  usage: ProcessUsage
}

/** The running sessions of a project, or the running chats. */
export interface UsageGroup {
  /** The project's root, or `chats`. */
  key: string
  name: string
  rows: UsageRow[]
}

/**
 * The sessions a look found running, under their projects in the sidebar's
 * order, then the chats; in each, those that hold the most memory first.
 * Each is named by `nameOf`, as the sidebar names it.
 */
export function usageGroups(
  sample: UsageSample,
  state: Pick<AppState, 'sessions'> & { projects: readonly Project[] },
  nameOf: (session: UiSession) => string,
): UsageGroup[] {
  const rows = (sessions: UiSession[]): UsageRow[] =>
    sessions
      .flatMap((session) => {
        const usage = sample.sessions[session.id]
        return usage === undefined ? [] : [{ session, name: nameOf(session), usage }]
      })
      .toSorted((a, b) => b.usage.memory - a.usage.memory)
  const groups: UsageGroup[] = state.projects.map((project) => ({
    key: project.root,
    name: project.name,
    rows: rows(
      state.sessions.filter(
        (session) => session.chatId === null && session.projectRoot === project.root,
      ),
    ),
  }))
  groups.push({
    key: 'chats',
    name: 'Chats',
    rows: rows(state.sessions.filter((session) => session.chatId !== null)),
  })
  return groups.filter((group) => group.rows.length > 0)
}
