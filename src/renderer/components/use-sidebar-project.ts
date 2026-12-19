import { useMemo } from 'react'
import type { RemoteComputer } from '../../shared/remote'
import { sidebarProjectOf, type SidebarProject } from '../lib/sidebar-project'
import { useAppStore } from '../store/app-store'
import { useRemoteStore } from '../store/remote-store'

const NO_COMPUTERS: RemoteComputer[] = []

/** The other computers added, in the order they were added. */
export function useComputers(): RemoteComputer[] {
  return useRemoteStore((state) => state.remote?.computers ?? NO_COMPUTERS)
}

/** The project the sidebar shows while Projects is chosen (see `sidebarProjectOf`). */
export function useSidebarProject(): SidebarProject | null {
  const projects = useAppStore((state) => state.projects)
  const chosen = useAppStore((state) => state.sidebarProject)
  const computers = useComputers()
  return useMemo(() => sidebarProjectOf(projects, computers, chosen), [projects, computers, chosen])
}
