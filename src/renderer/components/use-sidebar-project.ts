import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type { RemoteComputer } from '../../shared/remote'
import { sessionState, type SessionState } from '../lib/session-state'
import { projectShown, type SidebarProject } from '../lib/sidebar-project'
import { useAppStore } from '../store/app-store'
import { useRemoteStore } from '../store/remote-store'

const NO_COMPUTERS: RemoteComputer[] = []

/** The other computers added, in the order they were added. */
export function useComputers(): RemoteComputer[] {
  return useRemoteStore((state) => state.remote?.computers ?? NO_COMPUTERS)
}

/** The project the sidebar shows (see `projectShown`). */
export function useSidebarProject(): SidebarProject | null {
  const projects = useAppStore((state) => state.projects)
  const chosen = useAppStore((state) => state.sidebarProject)
  const computers = useComputers()
  return useMemo(() => projectShown(projects, computers, chosen), [projects, computers, chosen])
}

/** The states of the sessions open in a project, by its root. */
export function useSessionStates(root: string): SessionState[] {
  return useAppStore(
    useShallow((state) =>
      state.sessions
        .filter((session) => session.projectRoot === root)
        .map((session) => sessionState(session)),
    ),
  )
}
