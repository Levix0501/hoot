import type { AgentState } from '../../shared/agents'
import type { ToolsState } from '../../shared/ipc'
import { toolStatus } from '../../shared/tool-status'
import { getCodingTool, normalizeHarnessOrder, type CodingToolId } from '../../shared/tools'
import { useAppStore } from '../store/app-store'

/** A harness before Hoot has looked for it. */
function unknownHarness(id: CodingToolId): AgentState {
  return {
    id,
    checking: true,
    detected: false,
    installation: null,
    latest: null,
    latestFailed: false,
    stable: null,
    releases: null,
    follow: { kind: 'latest' },
    installRoute: 'official',
    copies: [],
    nodeRequirement: null,
    operation: null,
    launchOptions: null,
    readingLaunchOptions: false,
  }
}

/**
 * Whether a harness is installed: as it was last looked for, and until it has
 * been, as the detection that runs when Hoot starts found it. One that neither
 * has got to yet is taken to be.
 */
export function harnessInstalled(harness: AgentState, tools: ToolsState): boolean {
  if (harness.detected) return harness.installation !== null
  return toolStatus(tools, getCodingTool(harness.id)) !== 'not-installed'
}

/** The harnesses in the user's order, those installed apart from the others. */
export function useHarnesses(): { installed: AgentState[]; notInstalled: AgentState[] } {
  const agents = useAppStore((state) => state.agents)
  const tools = useAppStore((state) => state.tools)
  const order = useAppStore((state) => state.launchSettings?.harnessOrder)
  const harnesses = normalizeHarnessOrder(order).map(
    (id) => agents?.agents.find((agent) => agent.id === id) ?? unknownHarness(id),
  )
  return {
    installed: harnesses.filter((harness) => harnessInstalled(harness, tools)),
    notInstalled: harnesses.filter((harness) => !harnessInstalled(harness, tools)),
  }
}
