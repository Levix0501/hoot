import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type { RemoteComputer } from '../../shared/remote'
import { sessionState, type SessionState } from '../lib/session-state'
import { projectTabs, type ProjectTabs, type SidebarProject } from '../lib/sidebar-project'
import { useAppStore } from '../store/app-store'
import { useRemoteStore } from '../store/remote-store'

const NO_COMPUTERS: RemoteComputer[] = []

/** The other computers added, in the order they were added. */
export function useComputers(): RemoteComputer[] {
  return useRemoteStore((state) => state.remote?.computers ?? NO_COMPUTERS)
}

/** The projects with a tab, and those whose tabs are hidden (see `projectTabs`). */
export function useProjectTabs(): ProjectTabs {
  const projects = useAppStore((state) => state.projects)
  const chosen = useAppStore((state) => state.sidebarProject)
  const hidden = useAppStore((state) => state.hiddenProjects)
  const computers = useComputers()
  return useMemo(
    () => projectTabs(projects, computers, chosen, hidden),
    [projects, computers, chosen, hidden],
  )
}

/** The project the sidebar shows (see `projectTabs`). */
export function useSidebarProject(): SidebarProject | null {
  return useProjectTabs().shown
}

/** The states of the sessions open in projects, by the projects' roots. */
export function useSessionStates(roots: readonly string[]): SessionState[] {
  return useAppStore(
    useShallow((state) =>
      state.sessions
        .filter((session) => roots.includes(session.projectRoot))
        .map((session) => sessionState(session)),
    ),
  )
}
