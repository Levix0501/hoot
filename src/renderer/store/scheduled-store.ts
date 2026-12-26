import { create } from 'zustand'
import { agentsChecking, chatAgent } from '../../shared/chats'
import { messages } from '../../shared/i18n/messages'
import { agentName, type Agent, type ProvidersState } from '../../shared/providers'
import { isRemotePath, type RemoteAgent } from '../../shared/remote'
import type {
  ScheduledTask,
  ScheduledTaskChanges,
  ScheduledTaskDraft,
} from '../../shared/scheduled-tasks'
import { api } from '../lib/api'
import { computerOfId } from '../lib/issue-projects'
import { toast } from '../lib/toast'
import { useAppStore, warnAboutWorktree } from './app-store'
import { useRemoteStore } from './remote-store'

interface ScheduledState {
  /** This computer's scheduled tasks and the other computers'. */
  tasks: ScheduledTask[]
  loaded: boolean
  /** The tasks being run by hand, by their ids, until the run's session starts. */
  runningIds: number[]
  /** Whether this computer stays awake for its scheduled tasks; `null` until that is known. */
  keepAwake: boolean | null
  loadTasks(): Promise<void>
  createTask(draft: ScheduledTaskDraft): Promise<ScheduledTask | null>
  updateTask(id: number, changes: ScheduledTaskChanges): Promise<ScheduledTask | null>
  deleteTask(id: number): Promise<boolean>
  /**
   * Runs a task now, without showing the session, whose light its page and
   * its card show. Resolves to whether the run started.
   */
  runTask(id: number): Promise<boolean>
  setKeepAwake(on: boolean): void
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Resolves display info for another computer's scheduled task's agent, among
 * that computer's agents (see `RemoteComputer.agents`): the one it names, or
 * the one marked Default there.
 */
export function resolveRemoteTaskAgent(
  agentId: string | null,
  agents: readonly RemoteAgent[] | null,
): {
  agent: RemoteAgent | null
  label: string
  isDefault: boolean
  unavailable: boolean
} {
  if (agentId === null) {
    const agent = agents?.find((candidate) => candidate.isDefault) ?? agents?.[0] ?? null
    return {
      agent,
      label: agent?.name ?? messages().scheduled.default,
      isDefault: true,
      unavailable: false,
    }
  }
  const agent = agents?.find((candidate) => candidate.id === agentId) ?? null
  return {
    agent,
    label: agent?.name ?? messages().scheduled.unavailableAgent,
    isDefault: false,
    unavailable: agent === null,
  }
}

/** Resolves display info for a scheduled task's agent (or Hoot's current default agent). */
export function resolveTaskAgent(
  agentId: string | null,
  providers: ProvidersState | null,
  usable: readonly Agent[],
  defaultAgent: Agent | null | undefined,
): {
  agent: Agent | null
  label: string
  isDefault: boolean
  unavailable: boolean
} {
  if (agentId === null) {
    return {
      agent: defaultAgent ?? null,
      label:
        defaultAgent && providers
          ? agentName(defaultAgent, providers)
          : messages().scheduled.default,
      isDefault: true,
      unavailable: false,
    }
  }
  const active = usable.find((candidate) => candidate.id === agentId)
  if (active && providers) {
    return {
      agent: active,
      label: agentName(active, providers),
      isDefault: false,
      unavailable: false,
    }
  }
  const configured = providers?.agents.find((candidate) => candidate.id === agentId)
  return {
    agent: configured ?? null,
    label:
      configured && providers
        ? agentName(configured, providers)
        : messages().scheduled.unavailableAgent,
    isDefault: false,
    unavailable: true,
  }
}

/** Says that a scheduled task, by its name, could not run, and why. */
function sayCouldNotRun(name: string, reason: string): void {
  toast.error(messages().scheduled.couldNotRun(name), { description: reason })
}

/**
 * The agent a run of a task starts, by its id: the one the task names, or the
 * default one, on the computer the task is on, where it runs. `null` when
 * there is none, which it says, or not known yet.
 */
function runAgent(task: ScheduledTask): string | null {
  const picked = task.agentId
  const computer = computerOfId(useRemoteStore.getState().remote?.computers ?? [], task.id)
  if (computer === undefined) return null
  if (computer !== null) {
    const { agent } = resolveRemoteTaskAgent(picked, computer.agents)
    if (agent !== null) return agent.id
    const { agentUnavailable, noAgentOn } = messages().scheduled
    sayCouldNotRun(task.name, picked === null ? noAgentOn(computer.name) : agentUnavailable)
    return null
  }
  const { tools, providers, launchSettings, showSettings } = useAppStore.getState()
  if (agentsChecking(tools, providers)) return null
  const agent = chatAgent(tools, providers, launchSettings, picked)
  if (agent === null) {
    sayCouldNotRun(task.name, messages().common.setUpAgentFirst)
    showSettings('agents')
    return null
  }
  if (picked !== null && agent.id !== picked) {
    sayCouldNotRun(task.name, messages().scheduled.agentUnavailable)
    return null
  }
  return agent.id
}

/**
 * Opens the session of a run, by the id of its saved session, as its row in
 * the sidebar does; an archived one comes back to the sidebar first.
 */
export async function openRun(sessionId: string): Promise<void> {
  const app = useAppStore.getState()
  const open = app.sessions.find((session) => session.savedSessionId === sessionId)
  const archived = app.archivedSessions.find((entry) => entry.id === sessionId)
  if (open !== undefined) app.selectSession(open.id)
  else if (archived === undefined) app.openSavedSession(sessionId)
  else if (await app.unarchiveSession(sessionId)) app.openCreatedSession(archived)
}

/** How many times the main process told of a change to the scheduled tasks. */
let changesHeard = 0

export const useScheduledStore = create<ScheduledState>((set, get) => {
  /** Puts a task that was made or changed among those there are. */
  const keep = (task: ScheduledTask) =>
    set(({ tasks }) => ({
      tasks: tasks.some(({ id }) => id === task.id)
        ? tasks.map((each) => (each.id === task.id ? task : each))
        : [...tasks, task],
    }))

  return {
    tasks: [],
    loaded: false,
    runningIds: [],
    keepAwake: null,

    async loadTasks() {
      const heard = changesHeard
      try {
        const [tasks, { keepAwake }] = await Promise.all([
          api.listScheduledTasks(),
          api.getWindowState(),
        ])
        set({
          // A change told of meanwhile is newer.
          ...(changesHeard === heard && { tasks }),
          // From then on, only this window changes it.
          ...(get().keepAwake === null && { keepAwake }),
          loaded: true,
        })
      } catch (error) {
        console.error('Could not list the scheduled tasks:', error)
        set({ loaded: true })
      }
    },

    async createTask(draft) {
      const result = await api
        .createScheduledTask(draft)
        .catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) }))
      if (!result.ok) {
        toast.error(messages().scheduled.couldNotCreate, { description: result.message })
        return null
      }
      keep(result.task)
      return result.task
    },

    async updateTask(id, changes) {
      const result = await api
        .updateScheduledTask(id, changes)
        .catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) }))
      if (!result.ok) {
        toast.error(messages().scheduled.couldNotSave, { description: result.message })
        return null
      }
      keep(result.task)
      return result.task
    },

    async deleteTask(id) {
      const result = await api
        .deleteScheduledTask(id)
        .catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) }))
      if (!result.ok) {
        toast.error(messages().scheduled.couldNotDelete, { description: result.message })
        return false
      }
      set(({ tasks }) => ({ tasks: tasks.filter((task) => task.id !== id) }))
      return true
    },

    async runTask(id) {
      const task = get().tasks.find((candidate) => candidate.id === id)
      if (!task || get().runningIds.includes(id)) return false
      const agentId = runAgent(task)
      if (agentId === null) return false
      set((state) => ({ runningIds: [...state.runningIds, id] }))
      try {
        const result = await api
          .runScheduledTask({ taskId: id, agentId })
          .catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) }))
        if (!result.ok) {
          sayCouldNotRun(task.name, result.message)
          return false
        }
        keep(result.task)
        // Unless its project left the list meanwhile.
        const { projects, openCreatedSession } = useAppStore.getState()
        const root = result.session.projectRoot
        if (!isRemotePath(root) && !projects.some((project) => project.root === root)) return false
        if (result.warning) warnAboutWorktree(result.warning)
        openCreatedSession(result.session, { show: false })
        return true
      } finally {
        set((state) => ({ runningIds: state.runningIds.filter((candidate) => candidate !== id) }))
      }
    },

    setKeepAwake(on) {
      set({ keepAwake: on })
      api.setKeepAwake(on)
    },
  }
})

// The main process tells of every change, to this computer's tasks and to the other computers'.
api.onScheduledTasksChanged((tasks) => {
  changesHeard += 1
  useScheduledStore.setState({ tasks, loaded: true })
})

api.onScheduledRunFailed(sayCouldNotRun)

// Kept in step with the projects as they are added or removed.
useAppStore.subscribe((state, previous) => {
  if (state.projects !== previous.projects && useScheduledStore.getState().loaded) {
    void useScheduledStore.getState().loadTasks()
  }
})
