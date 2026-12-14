import { create } from 'zustand'
import { agentsChecking, chatAgent } from '../../shared/chats'
import { agentName, type Agent, type ProvidersState } from '../../shared/providers'
import { isRemotePath, type RemoteAgent } from '../../shared/remote'
import type { Routine, RoutineChanges, RoutineDraft } from '../../shared/routines'
import { api } from '../lib/api'
import { computerOfId } from '../lib/issue-projects'
import { toast } from '../lib/toast'
import { useAppStore, warnAboutWorktree } from './app-store'
import { useRemoteStore } from './remote-store'

export interface RunRoutineOverrides {
  agentId?: string | null
}

interface RoutinesState {
  routines: Routine[]
  loaded: boolean
  runningIds: number[]
  loadRoutines(): Promise<void>
  createRoutine(draft: RoutineDraft): Promise<Routine | null>
  updateRoutine(id: number, changes: RoutineChanges): Promise<Routine | null>
  duplicateRoutine(id: number): Promise<Routine | null>
  deleteRoutine(id: number): Promise<boolean>
  togglePin(id: number): Promise<void>
  runRoutine(id: number, overrides?: RunRoutineOverrides): Promise<boolean>
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Resolves display info for another computer's routine's agent, among that
 * computer's agents (see `RemoteComputer.agents`): the one it names, or the
 * one marked Default there.
 */
export function resolveRemoteRoutineAgent(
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
    return { agent, label: agent?.name ?? 'Default', isDefault: true, unavailable: false }
  }
  const agent = agents?.find((candidate) => candidate.id === agentId) ?? null
  return {
    agent,
    label: agent?.name ?? 'Unavailable agent',
    isDefault: false,
    unavailable: agent === null,
  }
}

/** Resolves display info for a routine's configured agent (or Hoot's current default agent). */
export function resolveRoutineAgent(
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
      label: defaultAgent && providers ? agentName(defaultAgent, providers) : 'Default',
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
    label: configured && providers ? agentName(configured, providers) : 'Unavailable agent',
    isDefault: false,
    unavailable: true,
  }
}

/** How many times the main process told of a change to the routines. */
let changesHeard = 0

export const useRoutinesStore = create<RoutinesState>((set, get) => ({
  routines: [],
  loaded: false,
  runningIds: [],

  async loadRoutines() {
    const heard = changesHeard
    try {
      const routines = await api.listRoutines()
      // A change told of meanwhile is newer.
      set(changesHeard === heard ? { routines, loaded: true } : { loaded: true })
    } catch (error) {
      console.error('Could not list the routines:', error)
      set({ loaded: true })
    }
  },

  async createRoutine(draft) {
    const result = await api
      .createRoutine(draft)
      .catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) }))
    if (!result.ok) {
      toast.error('Could not create the routine.', { description: result.message })
      return null
    }
    set((state) => ({
      routines: [result.routine, ...state.routines.filter((item) => item.id !== result.routine.id)],
      loaded: true,
    }))
    return result.routine
  },

  async updateRoutine(id, changes) {
    const result = await api
      .updateRoutine(id, changes)
      .catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) }))
    if (!result.ok) {
      toast.error('Could not save the routine.', { description: result.message })
      return null
    }
    set((state) => ({
      routines: state.routines.map((item) =>
        item.id === result.routine.id ? result.routine : item,
      ),
    }))
    return result.routine
  },

  async duplicateRoutine(id) {
    const result = await api
      .duplicateRoutine(id)
      .catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) }))
    if (!result.ok) {
      toast.error('Could not duplicate the routine.', { description: result.message })
      return null
    }
    set((state) => ({
      routines: [result.routine, ...state.routines.filter((item) => item.id !== result.routine.id)],
    }))
    return result.routine
  },

  async deleteRoutine(id) {
    const result = await api
      .deleteRoutine(id)
      .catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) }))
    if (!result.ok) {
      toast.error('Could not delete the routine.', { description: result.message })
      return false
    }
    set((state) => ({
      routines: state.routines.filter((item) => item.id !== id),
    }))
    return true
  },

  async togglePin(id) {
    const routine = get().routines.find((candidate) => candidate.id === id)
    if (!routine) return
    await get().updateRoutine(id, { pinned: !routine.pinned })
  },

  async runRoutine(id, overrides) {
    const routine = get().routines.find((candidate) => candidate.id === id)
    if (!routine || get().runningIds.includes(id)) return false

    const app = useAppStore.getState()
    const requestedAgentId = overrides?.agentId !== undefined ? overrides.agentId : routine.agentId
    // Another computer's routine runs there, with one of its agents, as its menus list them.
    const computer = computerOfId(useRemoteStore.getState().remote?.computers ?? [], id)
    if (computer === undefined) return false
    let agentId: string
    if (computer !== null) {
      const { agent } = resolveRemoteRoutineAgent(requestedAgentId, computer.agents)
      if (agent === null) {
        toast.error(`Could not run "${routine.name}".`, {
          description:
            requestedAgentId === null
              ? `No agent is set up on ${computer.name}.`
              : 'The selected agent is unavailable. Choose another agent or edit the routine.',
        })
        return false
      }
      agentId = agent.id
    } else {
      if (agentsChecking(app.tools, app.providers)) return false
      const agent = chatAgent(app.tools, app.providers, app.launchSettings, requestedAgentId)

      if (requestedAgentId !== null && agent?.id !== requestedAgentId) {
        toast.error(`Could not run "${routine.name}".`, {
          description:
            'The selected agent is unavailable. Choose another agent or edit the routine.',
        })
        return false
      }

      if (agent === null) {
        toast.error(`Could not run "${routine.name}".`, {
          description: 'Set up an agent in the Agents page first.',
        })
        app.showSettings('agents')
        return false
      }
      agentId = agent.id
    }

    set((state) => ({ runningIds: [...state.runningIds, id] }))
    try {
      const result = await api
        .runRoutine({ routineId: id, agentId })
        .catch((error: unknown) => ({ ok: false as const, message: errorMessage(error) }))
      if (!result.ok) {
        toast.error(`Could not run "${routine.name}".`, { description: result.message })
        return false
      }

      set((state) => ({
        routines: state.routines.map((candidate) =>
          candidate.id === result.routine.id ? result.routine : candidate,
        ),
      }))

      const latestApp = useAppStore.getState()
      if (result.kind === 'chat') {
        latestApp.setGroupExpanded('chats', true)
        latestApp.openCreatedChat(result.chat)
        return true
      }

      const root = result.session.projectRoot
      if (!isRemotePath(root) && !latestApp.projects.some((project) => project.root === root)) {
        return false
      }
      if (result.warning) warnAboutWorktree(result.warning)
      latestApp.expandProject(root)
      if (result.worktreePath === null) {
        latestApp.setLocalExpanded(root, true)
      } else {
        latestApp.setWorktreeExpanded(root, result.worktreePath, true)
      }
      latestApp.openCreatedSession(result.session)
      return true
    } finally {
      set((state) => ({ runningIds: state.runningIds.filter((candidate) => candidate !== id) }))
    }
  },
}))

// The main process tells of every change, to this computer's routines and to the other computers'.
api.onRoutinesChanged((routines) => {
  changesHeard += 1
  useRoutinesStore.setState({ routines, loaded: true })
})

// Keep routines in sync whenever projects are added or removed.
useAppStore.subscribe((state, previous) => {
  if (state.projects !== previous.projects && useRoutinesStore.getState().loaded) {
    void useRoutinesStore.getState().loadRoutines()
  }
})
